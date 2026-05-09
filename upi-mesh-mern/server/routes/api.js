const express = require('express');
const router = express.Router();

const serverKey = require('../crypto/serverKeyHolder');
const demoService = require('../services/demoService');
const meshSimulator = require('../services/meshSimulator');
const bridgeIngestion = require('../services/bridgeIngestion');
const idempotency = require('../services/idempotencyService');
const Account = require('../models/Account');
const Transaction = require('../models/Transaction');

// ------------------------------------------------------------------ key

router.get('/server-key', (req, res) => {
  res.json({
    publicKey: serverKey.getPublicKeyBase64(),
    algorithm: 'RSA-2048 / OAEP-SHA256',
    hybridScheme: 'RSA-OAEP encrypts an AES-256-GCM session key',
  });
});

// ---------------------------------------------------------------- demo

/**
 * Demo helper: build a packet on the server (simulating a sender phone)
 * and inject it into the mesh at the given device.
 */
router.post('/demo/send', (req, res) => {
  try {
    const { senderVpa, receiverVpa, amount, pin, ttl, startDevice } = req.body;
    const packet = demoService.createPacket(
      senderVpa, receiverVpa, amount, pin,
      ttl ?? 5
    );

    const device = startDevice || 'phone-alice';
    meshSimulator.inject(device, packet);

    res.json({
      packetId: packet.packetId,
      ciphertextPreview: packet.ciphertext.substring(0, 64) + '...',
      ttl: packet.ttl,
      injectedAt: device,
    });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// -------------------------------------------------------------- mesh sim

router.get('/mesh/state', (req, res) => {
  const deviceData = meshSimulator.getDevices().map(d => ({
    deviceId: d.deviceId,
    hasInternet: d.hasInternet(),
    packetCount: d.packetCount(),
    packetIds: d.getHeldPackets().map(p => p.packetId.substring(0, 8)),
  }));
  res.json({
    devices: deviceData,
    idempotencyCacheSize: idempotency.size(),
  });
});

router.post('/mesh/gossip', (req, res) => {
  const result = meshSimulator.gossipOnce();
  res.json({
    transfers: result.transfers,
    deviceCounts: result.deviceCounts,
  });
});

/**
 * "All bridge nodes simultaneously walk outside and get 4G."
 */
router.post('/mesh/flush', async (req, res) => {
  try {
    const uploads = meshSimulator.collectBridgeUploads();
    const results = [];

    for (const up of uploads) {
      const r = await bridgeIngestion.ingest(up.packet, up.bridgeNodeId, 5 - up.packet.ttl);
      results.push({
        bridgeNode: up.bridgeNodeId,
        packetId: up.packet.packetId.substring(0, 8),
        outcome: r.outcome,
        reason: r.reason || '',
        transactionId: r.transactionId || -1,
      });
    }

    res.json({
      uploadsAttempted: uploads.length,
      results,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

router.post('/mesh/reset', (req, res) => {
  meshSimulator.resetMesh();
  idempotency.clear();
  res.json({ status: 'mesh and idempotency cache cleared' });
});

// -------------------------------------------------------------- bridge

router.post('/bridge/ingest', async (req, res) => {
  try {
    const bridgeNodeId = req.headers['x-bridge-node-id'] || 'unknown';
    const hopCount = parseInt(req.headers['x-hop-count']) || 0;
    const result = await bridgeIngestion.ingest(req.body, bridgeNodeId, hopCount);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ------------------------------------------------------------- accounts

router.get('/accounts', async (req, res) => {
  try {
    const accounts = await Account.find().sort({ vpa: 1 });
    res.json(accounts);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/transactions', async (req, res) => {
  try {
    const txs = await Transaction.find().sort({ _id: -1 }).limit(20);
    res.json(txs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
