import React, { useState, useEffect, useCallback, useRef } from 'react';

const API = '/api';

function App() {
  const [meshState, setMeshState] = useState({ devices: [], idempotencyCacheSize: 0 });
  const [accounts, setAccounts] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState({});

  // Form state
  const [senderVpa, setSenderVpa] = useState('alice@demo');
  const [receiverVpa, setReceiverVpa] = useState('bob@demo');
  const [amount, setAmount] = useState(500);
  const [pin, setPin] = useState('1234');

  const logRef = useRef(null);

  const addLog = useCallback((msg) => {
    const time = new Date().toLocaleTimeString();
    setLogs(prev => [`[${time}] ${msg}`, ...prev.slice(0, 99)]);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [meshRes, accRes, txRes] = await Promise.all([
        fetch(`${API}/mesh/state`).then(r => r.json()),
        fetch(`${API}/accounts`).then(r => r.json()),
        fetch(`${API}/transactions`).then(r => r.json()),
      ]);
      setMeshState(meshRes);
      setAccounts(accRes);
      setTransactions(txRes);
    } catch (e) {
      console.error('Refresh failed:', e);
    }
  }, []);

  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, 3000);
    return () => clearInterval(interval);
  }, [refresh]);

  const sendPacket = async () => {
    setLoading(l => ({ ...l, send: true }));
    try {
      const body = {
        senderVpa, receiverVpa,
        amount: parseFloat(amount),
        pin, ttl: 5,
        startDevice: 'phone-alice',
      };
      const r = await fetch(`${API}/demo/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).then(r => r.json());
      addLog(`📤 Packet ${r.packetId.substring(0, 8)} encrypted & injected at ${r.injectedAt} (TTL ${r.ttl})`);
      addLog(`   ciphertext (truncated): ${r.ciphertextPreview}`);
      refresh();
    } catch (e) {
      addLog(`❌ Error: ${e.message}`);
    }
    setLoading(l => ({ ...l, send: false }));
  };

  const gossip = async () => {
    setLoading(l => ({ ...l, gossip: true }));
    try {
      const r = await fetch(`${API}/mesh/gossip`, { method: 'POST' }).then(r => r.json());
      addLog(`🔄 Gossip: ${r.transfers} transfer(s) — ${JSON.stringify(r.deviceCounts)}`);
      refresh();
    } catch (e) {
      addLog(`❌ Error: ${e.message}`);
    }
    setLoading(l => ({ ...l, gossip: false }));
  };

  const flushBridges = async () => {
    setLoading(l => ({ ...l, flush: true }));
    try {
      const r = await fetch(`${API}/mesh/flush`, { method: 'POST' }).then(r => r.json());
      addLog(`📡 ${r.uploadsAttempted} bridge upload(s):`);
      r.results.forEach(res => {
        addLog(`   ${res.bridgeNode} packet ${res.packetId} → ${res.outcome}${res.reason ? ` (${res.reason})` : ''}`);
      });
      refresh();
    } catch (e) {
      addLog(`❌ Error: ${e.message}`);
    }
    setLoading(l => ({ ...l, flush: false }));
  };

  const resetMesh = async () => {
    setLoading(l => ({ ...l, reset: true }));
    try {
      await fetch(`${API}/mesh/reset`, { method: 'POST' });
      addLog('🗑 mesh + idempotency cache cleared');
      refresh();
    } catch (e) {
      addLog(`❌ Error: ${e.message}`);
    }
    setLoading(l => ({ ...l, reset: false }));
  };

  return (
    <div className="container">
      {/* Header */}
      <div className="header">
        <h1>📡 UPI Offline Mesh</h1>
        <p>
          Send money in a basement with zero internet. Encrypted packets gossip from
          phone to phone until one with 4G reaches the backend.
        </p>
        <span className="tech-badge">⚡ Powered by MERN Stack</span>
      </div>

      {/* Controls */}
      <div className="controls">
        <h3>🎬 Demo Flow</h3>

        <div className="step">
          <span className="step-num">1</span>
          <div className="step-content">
            <strong>Compose payment</strong>
            <span className="step-desc"> — simulates sender phone</span>
            <div className="form-row">
              <select value={senderVpa} onChange={e => setSenderVpa(e.target.value)}>
                <option>alice@demo</option>
                <option>bob@demo</option>
                <option>carol@demo</option>
              </select>
              <span className="arrow">→</span>
              <select value={receiverVpa} onChange={e => setReceiverVpa(e.target.value)}>
                <option>bob@demo</option>
                <option>carol@demo</option>
                <option>alice@demo</option>
                <option>dave@demo</option>
              </select>
              <label>₹</label>
              <input type="number" value={amount} onChange={e => setAmount(e.target.value)} style={{ width: 100 }} />
              <label>PIN</label>
              <input type="text" value={pin} onChange={e => setPin(e.target.value)} style={{ width: 80 }} maxLength={4} />
              <button className="btn-primary" onClick={sendPacket} disabled={loading.send}>
                {loading.send ? <span className="spinner" /> : '📤'} Inject into Mesh
              </button>
            </div>
          </div>
        </div>

        <div className="step">
          <span className="step-num">2</span>
          <div className="step-content">
            <strong>Gossip</strong>
            <span className="step-desc"> — packets hop device-to-device</span>
            <div className="form-row">
              <button className="btn-secondary" onClick={gossip} disabled={loading.gossip}>
                {loading.gossip ? <span className="spinner" /> : '🔄'} Run Gossip Round
              </button>
            </div>
          </div>
        </div>

        <div className="step">
          <span className="step-num">3</span>
          <div className="step-content">
            <strong>Bridge node walks outside, hits 4G</strong>
            <span className="step-desc"> — parallel uploads exercise idempotency</span>
            <div className="form-row">
              <button className="btn-secondary" onClick={flushBridges} disabled={loading.flush}>
                {loading.flush ? <span className="spinner" /> : '📡'} Bridges Upload to Backend
              </button>
            </div>
          </div>
        </div>

        <div className="form-row" style={{ marginTop: 8 }}>
          <button className="btn-danger" onClick={resetMesh} disabled={loading.reset}>
            {loading.reset ? <span className="spinner" /> : '🗑'} Reset Mesh + Cache
          </button>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-2">
        {/* Mesh Devices */}
        <div className="card">
          <h2><span className="icon">📱</span> Mesh Devices</h2>
          {meshState.devices.map(d => (
            <div key={d.deviceId} className={`device ${d.hasInternet ? 'bridge' : 'offline'}`}>
              <div className="device-header">
                <span className="device-name">{d.deviceId}</span>
                <span className={`badge ${d.hasInternet ? 'badge-online' : 'badge-offline'}`}>
                  {d.hasInternet ? '🌐 4G' : '🚫 OFFLINE'}
                </span>
              </div>
              <div className="packet-count">holding {d.packetCount} packet(s)</div>
              <div>
                {d.packetIds.map(id => (
                  <span key={id} className="packet-id">{id}</span>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Account Balances */}
        <div className="card">
          <h2><span className="icon">🏦</span> Account Balances</h2>
          <table>
            <thead>
              <tr><th>VPA</th><th>Holder</th><th>Balance</th></tr>
            </thead>
            <tbody>
              {accounts.map(a => (
                <tr key={a.vpa}>
                  <td>{a.vpa}</td>
                  <td>{a.holderName}</td>
                  <td className="balance">₹{parseFloat(a.balance).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="cache-info">Idempotency cache size: {meshState.idempotencyCacheSize}</p>
        </div>
      </div>

      {/* Transaction Ledger */}
      <div className="card section-gap">
        <h2><span className="icon">📜</span> Transaction Ledger</h2>
        <table>
          <thead>
            <tr>
              <th>ID</th><th>From</th><th>To</th><th>Amount</th>
              <th>Status</th><th>Bridge</th><th>Hops</th><th>Settled</th>
            </tr>
          </thead>
          <tbody>
            {transactions.map(t => (
              <tr key={t._id}>
                <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>
                  {t._id.substring(t._id.length - 6)}
                </td>
                <td>{t.senderVpa}</td>
                <td>{t.receiverVpa}</td>
                <td className="balance">₹{parseFloat(t.amount).toFixed(2)}</td>
                <td className={`status-${t.status}`}>{t.status}</td>
                <td>{t.bridgeNodeId}</td>
                <td>{t.hopCount}</td>
                <td style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {new Date(t.settledAt).toLocaleTimeString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Activity Log */}
      <div className="card section-gap">
        <h2><span className="icon">🪵</span> Activity Log</h2>
        <div className="log" ref={logRef}>
          {logs.join('\n') || 'Waiting for activity...'}
        </div>
      </div>
    </div>
  );
}

export default App;
