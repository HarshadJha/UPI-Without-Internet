const crypto = require('crypto');
const serverKey = require('./serverKeyHolder');

/**
 * Hybrid encryption — the same pattern used by TLS, PGP, Signal, etc.
 *
 * Why hybrid? RSA can only encrypt small data (~245 bytes for a 2048-bit key).
 * Our payment instruction (JSON) might be ~300 bytes, and in real use we might
 * include device certificates and signatures pushing it well over.
 *
 * Solution: generate a fresh AES key per packet, encrypt the JSON with AES-GCM
 * (fast + authenticated), then encrypt JUST the AES key with RSA-OAEP.
 *
 * Wire format (after base64 encoding):
 *   [ 256 bytes RSA-encrypted AES key ][ 12 bytes GCM IV ][ ciphertext + 16-byte tag ]
 *
 * AES-GCM is authenticated encryption: any single-bit tampering with the ciphertext
 * causes decryption to fail with an exception. This is what makes it safe for
 * untrusted intermediates to hold.
 */

const RSA_ENCRYPTED_KEY_BYTES = 256; // for 2048-bit RSA
const GCM_IV_BYTES = 12;
const GCM_TAG_BYTES = 16;
const AES_KEY_BYTES = 32; // 256-bit

/**
 * Encrypt a payment instruction with the server's public key.
 * Called by the simulated sender device.
 */
function encrypt(instruction, publicKeyPem) {
  const plaintext = Buffer.from(JSON.stringify(instruction), 'utf8');

  // 1. Generate a one-time AES key for this packet.
  const aesKey = crypto.randomBytes(AES_KEY_BYTES);

  // 2. AES-GCM encrypt the payload.
  const iv = crypto.randomBytes(GCM_IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag(); // 16 bytes

  // 3. RSA-OAEP encrypt the AES key with the server's public key.
  const encryptedAesKey = crypto.publicEncrypt(
    {
      key: publicKeyPem,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    aesKey
  );

  // 4. Pack: [encrypted AES key][IV][AES ciphertext + tag]
  //    Note: Node's AES-GCM separates ciphertext and tag. We append tag to ciphertext
  //    to match the Java wire format where GCM appends the tag automatically.
  const packed = Buffer.concat([encryptedAesKey, iv, encrypted, authTag]);
  return packed.toString('base64');
}

/**
 * Decrypt with the server's private key.
 * If anything has been tampered with — wrong key, modified ciphertext,
 * truncated input — this throws.
 */
function decrypt(base64Ciphertext) {
  const all = Buffer.from(base64Ciphertext, 'base64');

  if (all.length < RSA_ENCRYPTED_KEY_BYTES + GCM_IV_BYTES + GCM_TAG_BYTES) {
    throw new Error('Ciphertext too short');
  }

  // Unpack
  const encryptedAesKey = all.subarray(0, RSA_ENCRYPTED_KEY_BYTES);
  const iv = all.subarray(RSA_ENCRYPTED_KEY_BYTES, RSA_ENCRYPTED_KEY_BYTES + GCM_IV_BYTES);
  const aesCiphertextWithTag = all.subarray(RSA_ENCRYPTED_KEY_BYTES + GCM_IV_BYTES);

  // Separate ciphertext and auth tag (last 16 bytes)
  const aesCiphertext = aesCiphertextWithTag.subarray(0, aesCiphertextWithTag.length - GCM_TAG_BYTES);
  const authTag = aesCiphertextWithTag.subarray(aesCiphertextWithTag.length - GCM_TAG_BYTES);

  // 1. RSA-decrypt the AES key.
  const aesKey = crypto.privateDecrypt(
    {
      key: serverKey.getPrivateKey(),
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    encryptedAesKey
  );

  // 2. AES-GCM decrypt + verify the tag.
  const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(aesCiphertext), decipher.final()]);

  return JSON.parse(plaintext.toString('utf8'));
}

/**
 * SHA-256 of the ciphertext. THIS is the idempotency key.
 *
 * Why ciphertext and not packetId? Because intermediates can rewrite packetId
 * but cannot forge a valid ciphertext for a different payload. Two delivered
 * copies of the same packet have identical ciphertexts, hence identical hashes.
 */
function hashCiphertext(base64Ciphertext) {
  return crypto.createHash('sha256').update(base64Ciphertext).digest('hex');
}

module.exports = { encrypt, decrypt, hashCiphertext };
