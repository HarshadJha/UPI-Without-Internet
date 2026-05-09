const hybridCrypto = require('../crypto/hybridCrypto');
const idempotency = require('./idempotencyService');
const settlement = require('./settlementService');

const maxAgeSeconds = parseInt(process.env.PACKET_MAX_AGE_SECONDS) || 86400;

/**
 * Orchestrates the full server-side pipeline for one inbound packet from a
 * bridge node:
 *
 *   1. Hash the ciphertext.
 *   2. Try to claim that hash via the idempotency cache.
 *      - If already claimed: this is a duplicate. Drop it.
 *   3. Decrypt the ciphertext with the server's private key.
 *      - If decryption fails: tampered or junk. Reject.
 *   4. Check freshness — reject if signedAt is too old (replay protection).
 *   5. Hand off to SettlementService for the actual debit/credit.
 */
async function ingest(packet, bridgeNodeId, hopCount) {
  try {
    const packetHash = hybridCrypto.hashCiphertext(packet.ciphertext);

    // ---- Idempotency gate ----
    if (!idempotency.claim(packetHash)) {
      console.log(`DUPLICATE packet ${packetHash.substring(0, 12)}... from bridge ${bridgeNodeId} — dropped`);
      return { outcome: 'DUPLICATE_DROPPED', packetHash, reason: null, transactionId: null };
    }

    // ---- Decrypt ----
    let instruction;
    try {
      instruction = hybridCrypto.decrypt(packet.ciphertext);
    } catch (e) {
      console.log(`Decryption failed for packet ${packetHash.substring(0, 12)}...: ${e.message}`);
      return { outcome: 'INVALID', packetHash, reason: 'decryption_failed', transactionId: null };
    }

    // ---- Freshness check (replay protection) ----
    const ageSeconds = (Date.now() - instruction.signedAt) / 1000;
    if (ageSeconds > maxAgeSeconds) {
      console.log(`Packet ${packetHash.substring(0, 12)}... too old (${ageSeconds}s), rejected`);
      return { outcome: 'INVALID', packetHash, reason: 'stale_packet', transactionId: null };
    }
    if (ageSeconds < -300) {
      return { outcome: 'INVALID', packetHash, reason: 'future_dated', transactionId: null };
    }

    // ---- Settle ----
    const tx = await settlement.settle(instruction, packetHash, bridgeNodeId, hopCount);
    return { outcome: 'SETTLED', packetHash, reason: null, transactionId: tx._id };

  } catch (e) {
    console.error(`Ingestion error: ${e.message}`, e);
    return { outcome: 'INVALID', packetHash: '?', reason: `internal_error: ${e.message}`, transactionId: null };
  }
}

module.exports = { ingest };
