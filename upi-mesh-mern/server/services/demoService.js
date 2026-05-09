const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const hybridCrypto = require('../crypto/hybridCrypto');
const serverKey = require('../crypto/serverKeyHolder');
const Account = require('../models/Account');

/**
 * Helper service that:
 *   - seeds demo accounts on startup
 *   - simulates "sender phone creates an encrypted packet" flow
 */

async function seedAccounts() {
  const count = await Account.countDocuments();
  if (count === 0) {
    await Account.insertMany([
      { vpa: 'alice@demo', holderName: 'Alice', balance: 5000.00 },
      { vpa: 'bob@demo',   holderName: 'Bob',   balance: 1000.00 },
      { vpa: 'carol@demo', holderName: 'Carol', balance: 2500.00 },
      { vpa: 'dave@demo',  holderName: 'Dave',  balance: 500.00 },
    ]);
    console.log('Seeded 4 demo accounts');
  }
}

/**
 * Simulates the sender's phone:
 *   1. Build a PaymentInstruction with a fresh nonce + signedAt timestamp.
 *   2. Encrypt with the server's public key (hybrid RSA+AES).
 *   3. Wrap in a MeshPacket with TTL.
 */
function createPacket(senderVpa, receiverVpa, amount, pin, ttl) {
  const instruction = {
    senderVpa,
    receiverVpa,
    amount,
    pinHash: sha256Hex(pin),
    nonce: uuidv4(),
    signedAt: Date.now(),
  };

  const ciphertext = hybridCrypto.encrypt(instruction, serverKey.getPublicKey());

  return {
    packetId: uuidv4(),
    ttl,
    createdAt: Date.now(),
    ciphertext,
  };
}

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

module.exports = { seedAccounts, createPacket };
