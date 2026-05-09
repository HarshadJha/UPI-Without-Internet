const mongoose = require('mongoose');

const accountSchema = new mongoose.Schema({
  vpa: {
    type: String,
    required: true,
    unique: true,
  },
  holderName: {
    type: String,
    required: true,
  },
  balance: {
    type: Number,
    required: true,
    default: 0,
  }
}, {
  // Enables optimistic concurrency control (the __v field)
  // Replaces @Version from JPA
  optimisticConcurrency: true
});

module.exports = mongoose.model('Account', accountSchema);
