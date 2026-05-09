const crypto = require('crypto');

/**
 * Holds the server's RSA keypair.
 *
 * In production, the private key would live in an HSM (Hardware Security Module)
 * or at least a KMS like AWS KMS / HashiCorp Vault. NEVER in the JAR or source.
 *
 * For this demo we generate a fresh keypair on every startup. The public key is
 * exposed via /api/server-key so the (simulated) sender devices can use it to
 * encrypt payloads.
 */

let keyPair = null;

function init() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  keyPair = { publicKey, privateKey };

  // Log a fingerprint (first 32 chars of base64-encoded DER)
  const pubDer = crypto.createPublicKey(publicKey).export({ type: 'spki', format: 'der' });
  const fingerprint = pubDer.toString('base64').substring(0, 32);
  console.log(`Server RSA keypair generated (2048-bit). Public key fingerprint: ${fingerprint}...`);
}

function getPublicKey() {
  return keyPair.publicKey;
}

function getPrivateKey() {
  return keyPair.privateKey;
}

function getPublicKeyBase64() {
  const pubDer = crypto.createPublicKey(keyPair.publicKey).export({ type: 'spki', format: 'der' });
  return pubDer.toString('base64');
}

module.exports = { init, getPublicKey, getPrivateKey, getPublicKeyBase64 };
