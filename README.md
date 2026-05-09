# UPI Offline Mesh — MERN Demo

A **Node.js + Express + React** application that demonstrates **offline UPI payments routed through a Bluetooth-style mesh network**. You're in a basement with zero connectivity. You send your friend ₹500. Your phone encrypts the payment, broadcasts it to nearby phones, and the packet hops device-to-device until *some* phone walks outside, gets 4G, and silently uploads it to this backend. The backend decrypts, deduplicates, and settles.

This repo contains the **full-stack MERN implementation** — an Express API server plus a React dashboard — along with a software simulator of the mesh so you can demo the whole flow on a single laptop without any real Bluetooth hardware.

> **Note:** This project was ported from a Spring Boot (Java) codebase to the MERN stack. All cryptographic logic, mesh simulation, and idempotency mechanisms have been faithfully reimplemented using Node.js's built-in `crypto` module.

---

## Table of Contents

1. [What this demo proves](#what-this-demo-proves)
2. [Tech Stack](#tech-stack)
3. [How to run it](#how-to-run-it)
4. [The demo flow (step by step)](#the-demo-flow-step-by-step)
5. [Architecture](#architecture)
6. [The three hard problems and how they're solved](#the-three-hard-problems-and-how-theyre-solved)
7. [File-by-file walkthrough](#file-by-file-walkthrough)
8. [API reference](#api-reference)
9. [What's NOT real (and what would change for production)](#whats-not-real-and-what-would-change-for-production)
10. [Honest limitations of the concept](#honest-limitations-of-the-concept)

---

## What this demo proves

The system shows three things working end to end:

1. **A payment can travel from sender to backend through untrusted intermediaries** without any of them being able to read or tamper with it. (Hybrid RSA + AES-GCM encryption.)
2. **Even if the same payment reaches the backend simultaneously through multiple bridge nodes, it settles exactly once.** (Idempotency via atomic compare-and-set on the ciphertext hash.)
3. **A tampered or replayed packet is rejected** before it touches the ledger.

You'll see all three in the dashboard.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Frontend** | React 18, Vanilla CSS (dark glassmorphism theme) |
| **Backend** | Node.js, Express.js |
| **Data Store** | In-memory store (zero-setup, like H2 in-memory) |
| **Cryptography** | Node.js `crypto` module (RSA-2048-OAEP + AES-256-GCM) |
| **Fonts** | Inter, JetBrains Mono (Google Fonts) |

---

## How to run it

### Prerequisites

- **Node.js 18+** installed. Check with `node -v`.
- That's it. No database, no Redis. Just Node.

### 1. Install dependencies

```bash
# Install server dependencies
cd upi-mesh-mern/server
npm install

# Install client dependencies
cd ../client
npm install
```

### 2. Start the backend

```bash
cd upi-mesh-mern/server
node server.js
```

You should see:
```
Server RSA keypair generated (2048-bit). Public key fingerprint: MIIBIjAN...
Seeded 4 demo accounts
UPI Mesh MERN server running on http://localhost:5000
```

### 3. Start the React frontend (in a separate terminal)

```bash
cd upi-mesh-mern/client
npm start
```

### 4. Open the dashboard

Once both servers are running, open:

**http://localhost:3000**

You'll get a premium dark dashboard with everything you need to drive the demo. The React dev server proxies API calls to the Express backend on port 5000.

### Stop the servers

`Ctrl+C` in each terminal.

---

## The demo flow (step by step)

The dashboard has four buttons that walk through the full pipeline. The intended sequence:

### Step 1 — Compose a payment

Choose sender, receiver, amount, PIN. Click **"📤 Inject into Mesh"**.

**What actually happens on the backend:**
- The server pretends to be the sender's phone.
- It builds a `PaymentInstruction` with a unique nonce (UUID) and current timestamp.
- It encrypts that with the server's RSA public key (using hybrid encryption — see below).
- It wraps the ciphertext in a `MeshPacket` with a TTL of 5.
- It hands the packet to `phone-alice`, an offline virtual device.

You'll see `phone-alice` now holds 1 packet.

### Step 2 — Run gossip rounds

Click **"🔄 Run Gossip Round"**. Then click it again.

Each round, every device that holds a packet broadcasts it to every other device within "Bluetooth range" (which, in our simulator, means everyone). TTL decrements per hop.

After 1 round: every device holds the packet. After 2 rounds: still every device — TTL is just lower.

### Step 3 — Bridge node walks outside

Click **"📡 Bridges Upload to Backend"**.

`phone-bridge` is the only device with `hasInternet=true`. The dashboard simulates that phone walking outside and getting 4G. It processes every packet it holds through the ingestion pipeline.

The backend pipeline runs:
1. Hash the ciphertext (`SHA-256`).
2. Try to claim the hash in the idempotency cache.
3. If claimed: decrypt with the server's RSA private key.
4. Verify freshness (signedAt within 24 hours).
5. Run the debit/credit settlement.

Watch the **Account Balances** table — money has moved. Watch the **Transaction Ledger** — a new row appears.

### Step 4 — Demonstrate idempotency (the killer feature)

1. Click **"🗑 Reset Mesh + Cache"** to start fresh.
2. Click **"📤 Inject into Mesh"** once.
3. Click **"🔄 Run Gossip Round"** twice — now all 5 devices hold the same packet.
4. Click **"📡 Bridges Upload to Backend"** — only one settles, duplicates are dropped.

The Activity Log will show `SETTLED` for the first and `DUPLICATE_DROPPED` for any extras.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         SENDER PHONE (offline)                          │
│  PaymentInstruction { sender, receiver, amount, pinHash, nonce, time }  │
│              │                                                          │
│              ▼ encrypt with server's RSA public key                     │
│   MeshPacket { packetId, ttl, createdAt, ciphertext }                   │
└──────────────────────────────────────┬──────────────────────────────────┘
                                       │ Bluetooth gossip
                                       ▼
        ┌─────────┐  hop   ┌─────────┐  hop   ┌─────────┐
        │stranger1│ ─────▶ │stranger2│ ─────▶ │ bridge  │ ◀── walks outside
        └─────────┘        └─────────┘        └────┬────┘     gets 4G
                                                   │
                                                   ▼ HTTP POST
┌─────────────────────────────────────────────────────────────────────────┐
│                   EXPRESS.JS BACKEND (Node.js)                           │
│                                                                         │
│  /api/bridge/ingest                                                     │
│       │                                                                 │
│       ▼                                                                 │
│  [1] hash ciphertext (SHA-256)                                          │
│       │                                                                 │
│       ▼                                                                 │
│  [2] idempotencyService.claim(hash)  ◀── atomic Map.has() check.        │
│       │                                  Single-threaded Node.js        │
│       │                                  guarantees atomicity.          │
│       ▼                                                                 │
│  [3] hybridCrypto.decrypt(ciphertext)                                   │
│       │       (RSA-OAEP unwraps AES key, AES-GCM decrypts payload       │
│       │        AND verifies the auth tag — tampering = exception)       │
│       ▼                                                                 │
│  [4] Freshness check: signedAt within last 24h                          │
│       │                                                                 │
│       ▼                                                                 │
│  [5] settlementService.settle()                                         │
│       Debit sender, credit receiver, write transaction ledger           │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## The three hard problems and how they're solved

### Problem 1: Untrusted intermediates

A random stranger's phone is carrying your transaction. How do you stop them from reading the amount or changing it?

**Solution: Hybrid encryption (RSA-OAEP + AES-GCM).**

The sender encrypts the payload with the server's public key. Only the server holds the private key, so intermediates see opaque ciphertext.

But RSA can only encrypt small data (~245 bytes for a 2048-bit key), and our payload is JSON that could exceed that. So we use the standard hybrid pattern:

1. Generate a fresh AES-256 key for *this packet*.
2. Encrypt the JSON with **AES-256-GCM** (fast + authenticated).
3. Encrypt just the AES key with **RSA-OAEP**.
4. Concatenate: `[256 bytes RSA-encrypted AES key][12 bytes IV][AES ciphertext + 16-byte GCM tag]`.

**Why GCM specifically?** It's authenticated encryption. If an intermediate flips one bit anywhere in the ciphertext, decryption throws an exception — the GCM tag won't verify. The server cannot be tricked into processing tampered data.

This is the same scheme TLS uses. See `server/crypto/hybridCrypto.js`.

### Problem 2: The duplicate-storm

Three bridge nodes hold the same packet. They all walk outside at the same instant. They all POST to `/api/bridge/ingest` within milliseconds of each other. If you naively process all three, the sender is debited ₹1500 instead of ₹500.

**Solution: Atomic compare-and-set on the ciphertext hash.**

The very first thing the server does on receiving a packet is compute `SHA-256(ciphertext)` and try to "claim" that hash:

```javascript
// idempotencyService.js
function claim(packetHash) {
  if (seen.has(packetHash)) return false;
  seen.set(packetHash, Date.now());
  return true;  // first claimer wins
}
```

Node.js is single-threaded, so `Map` operations are inherently atomic. Only the first caller proceeds to decrypt and settle. The rest are short-circuited as `DUPLICATE_DROPPED`.

**Why hash the ciphertext, not the packetId or the cleartext?**
- `packetId` can be rewritten by a malicious intermediate. Two copies of the same payment could have different packetIds. Bad key.
- The cleartext requires decryption first. We want to dedupe *before* spending CPU on RSA.
- The ciphertext is authenticated by GCM, so any tampering is detectable on decrypt. Two legitimate deliveries of the same payment have byte-identical ciphertexts.

In production this `Map` becomes Redis: `SET key NX EX 86400`. Same semantics, distributed across replicas.

### Problem 3: Replay attacks

An attacker who captured a ciphertext weeks ago could replay it whenever convenient.

**Solution: Two layers.**

1. **Inside the encrypted payload**, the sender includes `signedAt` (epoch millis). The server rejects any packet older than 24 hours. The attacker can't change `signedAt` without breaking the GCM tag.
2. **Inside the encrypted payload**, the sender includes a **nonce** (UUID). Even if Alice legitimately sends Bob ₹100 twice, the nonces differ → ciphertexts differ → hashes differ → both settle. But a *replay* of one specific signed packet is byte-identical, so the idempotency cache catches it.

See `server/services/bridgeIngestion.js` for the freshness check.

---

## File-by-file walkthrough

```
upi-mesh-mern/
├── server/                              Express.js backend
│   ├── server.js                        Entry point — starts Express, seeds data
│   ├── .env                             Config: port, TTL settings
│   ├── package.json                     Dependencies: express, cors, dotenv, uuid
│   │
│   ├── crypto/                          ── Cryptography layer
│   │   ├── serverKeyHolder.js           Generates RSA-2048 keypair on startup
│   │   └── hybridCrypto.js              RSA-OAEP + AES-256-GCM encrypt/decrypt + hash
│   │
│   ├── services/                        ── Business logic
│   │   ├── demoService.js               Seeds accounts, simulates a sender phone
│   │   ├── VirtualDevice.js             One simulated phone in the mesh
│   │   ├── meshSimulator.js             Gossip protocol across virtual devices
│   │   ├── idempotencyService.js        In-memory Map = Node.js equivalent of Redis SETNX
│   │   ├── settlementService.js         Debit + credit + transaction ledger insert
│   │   └── bridgeIngestion.js           THE pipeline: hash → claim → decrypt → freshness → settle
│   │
│   ├── store/                           ── Data layer
│   │   └── inMemoryStore.js             In-memory store (accounts + transactions)
│   │
│   └── routes/                          ── HTTP layer
│       └── api.js                       All REST endpoints
│
└── client/                              React frontend
    ├── public/index.html                HTML shell with Google Fonts
    └── src/
        ├── index.js                     React entry point
        ├── index.css                    Premium dark theme (glassmorphism + gradients)
        └── App.js                       Dashboard — mesh view, accounts, ledger, activity log
```

---

## API reference

| Method | Path | What it does |
|--------|------|-------------|
| GET | `/` | Dashboard (React in production, redirect msg in dev) |
| GET | `/api/server-key` | Server's RSA public key (base64) |
| GET | `/api/accounts` | All accounts and balances |
| GET | `/api/transactions` | Last 20 transactions |
| GET | `/api/mesh/state` | Current state of every virtual device |
| POST | `/api/demo/send` | Simulate sender phone — encrypt + inject packet |
| POST | `/api/mesh/gossip` | Run one round of gossip across the mesh |
| POST | `/api/mesh/flush` | Bridges with internet upload to backend |
| POST | `/api/mesh/reset` | Clear mesh + idempotency cache |
| POST | `/api/bridge/ingest` | **The production endpoint.** Real bridges POST here |

### Request format for `/api/bridge/ingest`

```http
POST /api/bridge/ingest
Content-Type: application/json
X-Bridge-Node-Id: phone-bridge-42
X-Hop-Count: 3

{
  "packetId": "550e8400-e29b-41d4-a716-446655440000",
  "ttl": 2,
  "createdAt": 1730000000000,
  "ciphertext": "base64-encoded-RSA-and-AES-blob"
}
```

Response:
```json
{
  "outcome": "SETTLED",
  "packetHash": "a3f8c9...",
  "reason": null,
  "transactionId": "1"
}
```

---

## What's NOT real (and what would change for production)

This is a teaching demo. To make it production-grade you'd swap these things:

| What's in the demo | What it would be in production |
|---|---|
| In-memory data store | MongoDB / PostgreSQL with replicas |
| `Map` for idempotency | Redis with `SET NX EX` |
| RSA keypair regenerated on every startup | Private key in HSM (AWS KMS, HashiCorp Vault). Public key cached on devices. |
| Server-side `demoService.createPacket()` | Same code running on Android, in a React Native / Kotlin port |
| Software-simulated mesh (`meshSimulator.js`) | Real BLE GATT or Wi-Fi Direct between phones |
| One settlement service that owns the ledger | Integration with NPCI / a real bank core |
| No auth on `/api/bridge/ingest` | Mutual TLS or signed bridge-node certificates |
| In-memory accounts seeded on startup | Real KYC'd users, real VPAs, real PIN verification against the bank |
| No rate limiting | Per-bridge-node rate limit, per-sender velocity check |
| Logs to console | Structured logs to a SIEM, alerts on `INVALID` spikes |

The cryptography and idempotency code is essentially production-shaped. The infrastructure around it is what changes.

---

## Honest limitations of the concept

These are not implementation bugs — they're inherent to "no internet, anywhere in the chain":

1. **The receiver has no way to verify the sender has the funds.** When sender hands receiver a phone showing "₹500 sent," it's an IOU, not a settled payment. If the sender's account is empty when the packet finally reaches the backend, the settlement will be `REJECTED` and the receiver is out ₹500 with no recourse. *This is why real offline UPI (UPI Lite) uses a pre-funded hardware-backed wallet* — to give cryptographic proof of available funds offline.
2. **A malicious sender can double-spend offline.** With ₹500 in their account, they could send a packet to Bob in basement A, walk to basement B, and send another ₹500 to Carol. Whichever packet hits the backend first wins; the other gets `REJECTED`. Same root cause as #1.
3. **Bluetooth in real life is hard.** Background BLE on Android is heavily throttled since Android 8. iOS peripheral mode is locked down. Two strangers' phones reliably forming a GATT connection while the apps aren't actively open is genuinely difficult. This demo skips that problem entirely by simulating the mesh.
4. **Privacy / liability.** A stranger carries your encrypted transaction packet on their phone. They can't read it, but its existence is metadata. In a real deployment you'd want to think about regulatory disclosures.

For a college / portfolio project: name the concept honestly as **"mesh-routed deferred settlement"** rather than "real-time offline UPI," and you'll have a much stronger pitch. The cryptography and idempotency work here is real engineering and worth showing off.

---

## Troubleshooting

**`node: command not found`** — Install Node.js 18+ from [nodejs.org](https://nodejs.org/).

**Port 3000 or 5000 already in use** — Change `PORT` in `server/.env` or kill the existing process.

**`npm start` fails in the client** — Make sure you ran `npm install` in the `client/` directory first.

**API calls fail from the React dashboard** — Make sure the Express server is running on port 5000. The React dev server proxies `/api/*` requests to it via the `proxy` setting in `client/package.json`.

---

## License

Demo code, no license. Use it however you want for learning.
