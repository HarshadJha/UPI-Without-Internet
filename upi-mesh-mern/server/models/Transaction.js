const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema({
  packetHash: {
    type: String,
    required: true,
    unique: true, // Replaces @Column(unique = true)
  },
  senderVpa: {
    type: String,
    required: true,
  },
  receiverVpa: {
    type: String,
    required: true,
  },
  amount: {
    type: Number,
    required: true,
  },
  signedAt: {
    type: Date,
    required: true,
  },
  settledAt: {
    type: Date,
    required: true,
    default: Date.now,
  },
  bridgeNodeId: {
    type: String,
    required: true,
  },
  hopCount: {
    type: Number,
    required: true,
  },
  status: {
    type: String,
    required: true,
    enum: ['SETTLED', 'REJECTED', 'DUPLICATE_DROPPED', 'INVALID'],
  }
});

module.exports = mongoose.model('Transaction', transactionSchema);
