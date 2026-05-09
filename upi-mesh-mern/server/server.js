require('dotenv').config();

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');

const serverKey = require('./crypto/serverKeyHolder');
const demoService = require('./services/demoService');
const idempotency = require('./services/idempotencyService');
const apiRoutes = require('./routes/api');

const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/upimesh';

async function start() {
  // 1. Generate RSA keypair
  serverKey.init();

  // 2. Connect to MongoDB
  try {
    await mongoose.connect(MONGODB_URI);
    console.log('Connected to MongoDB');
  } catch (err) {
    console.error('MongoDB connection error:', err.message);
    console.error('Make sure MongoDB is running on mongodb://127.0.0.1:27017');
    process.exit(1);
  }

  // 3. Seed demo accounts
  await demoService.seedAccounts();

  // 4. Start idempotency eviction
  idempotency.startEviction();

  // 5. Create Express app
  const app = express();
  app.use(cors());
  app.use(express.json());

  // API routes
  app.use('/api', apiRoutes);

  // Serve React frontend in production (if build exists)
  const fs = require('fs');
  const clientBuild = path.join(__dirname, '..', 'client', 'build');
  if (fs.existsSync(clientBuild)) {
    app.use(express.static(clientBuild));
    app.get('*', (req, res) => {
      res.sendFile(path.join(clientBuild, 'index.html'));
    });
  } else {
    app.get('/', (req, res) => {
      res.send(`
        <html><body style="background:#0a0e17;color:#f1f5f9;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;flex-direction:column">
          <h1 style="color:#38bdf8">📡 UPI Mesh — API Server</h1>
          <p>The API is running. For the dashboard, open <a href="http://localhost:3000" style="color:#34d399">http://localhost:3000</a> (React dev server).</p>
          <p style="color:#64748b;margin-top:8px">Or run <code style="background:#1e293b;padding:4px 8px;border-radius:4px">npm run build</code> in the client folder to serve from here.</p>
        </body></html>
      `);
    });
  }

  app.listen(PORT, () => {
    console.log(`UPI Mesh MERN server running on http://localhost:${PORT}`);
  });
}

start().catch(err => {
  console.error('Startup failed:', err);
  process.exit(1);
});
