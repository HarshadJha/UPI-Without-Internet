/**
 * In-memory idempotency cache. In production this would be Redis with SETNX +
 * TTL — exactly the same semantics, just distributed across instances.
 *
 * The contract:
 *   - claim(hash) returns true on first call, false on every call after that
 *     (within the TTL window)
 *   - the operation is atomic for single-threaded Node.js
 *
 * This is what kills the "three bridges deliver simultaneously" problem.
 */

const seen = new Map(); // hash -> timestamp (ms)
let ttlSeconds = parseInt(process.env.IDEMPOTENCY_TTL_SECONDS) || 86400;

/**
 * Try to claim a hash. Returns true if this caller is the first; false if
 * someone else already claimed it (i.e. the packet is a duplicate).
 */
function claim(packetHash) {
  if (seen.has(packetHash)) {
    return false;
  }
  seen.set(packetHash, Date.now());
  return true;
}

function size() {
  return seen.size;
}

function clear() {
  seen.clear();
}

/** Periodically evict entries past their TTL so the map doesn't grow forever. */
function startEviction() {
  setInterval(() => {
    const cutoff = Date.now() - ttlSeconds * 1000;
    for (const [hash, timestamp] of seen) {
      if (timestamp < cutoff) {
        seen.delete(hash);
      }
    }
  }, 60_000);
}

module.exports = { claim, size, clear, startEviction };
