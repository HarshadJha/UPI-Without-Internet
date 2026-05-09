const mongoose = require('mongoose');
const Account = require('../models/Account');
const Transaction = require('../models/Transaction');

/**
 * Where the actual ledger update happens.
 * Uses Mongoose sessions/transactions for atomicity.
 */

async function settle(instruction, packetHash, bridgeNodeId, hopCount) {
  // If the user's MongoDB deployment doesn't support transactions (e.g. standalone local without replica set),
  // we fallback to non-transactional updates.
  let session = null;
  const isTransactionSupported = mongoose.connection.client.topology.s.description.type !== 'Standalone';

  if (isTransactionSupported) {
    session = await mongoose.startSession();
    session.startTransaction();
  }

  try {
    const sender = await Account.findOne({ vpa: instruction.senderVpa }).session(session);
    if (!sender) throw new Error(`Unknown sender VPA: ${instruction.senderVpa}`);

    const receiver = await Account.findOne({ vpa: instruction.receiverVpa }).session(session);
    if (!receiver) throw new Error(`Unknown receiver VPA: ${instruction.receiverVpa}`);

    const amount = instruction.amount;
    if (amount <= 0) throw new Error('Amount must be positive');

    if (sender.balance < amount) {
      console.log(`Insufficient balance: ${sender.vpa} has ₹${sender.balance}, tried to send ₹${amount}`);
      const rejectedTx = await recordRejected(instruction, packetHash, bridgeNodeId, hopCount, session);
      if (session) await session.commitTransaction();
      return rejectedTx;
    }

    // Debit sender, credit receiver
    sender.balance -= amount;
    receiver.balance += amount;
    
    await sender.save({ session });
    await receiver.save({ session });

    const tx = new Transaction({
      packetHash,
      senderVpa: instruction.senderVpa,
      receiverVpa: instruction.receiverVpa,
      amount,
      signedAt: new Date(instruction.signedAt),
      settledAt: new Date(),
      bridgeNodeId,
      hopCount,
      status: 'SETTLED',
    });
    
    await tx.save({ session });

    if (session) await session.commitTransaction();

    console.log(
      `SETTLED ₹${amount} from ${sender.vpa} to ${receiver.vpa} ` +
      `(packetHash=${packetHash.substring(0, 12)}..., bridge=${bridgeNodeId}, hops=${hopCount})`
    );

    return tx;
  } catch (error) {
    if (session) await session.abortTransaction();
    throw error;
  } finally {
    if (session) await session.endSession();
  }
}

async function recordRejected(instruction, packetHash, bridgeNodeId, hopCount, session) {
  const tx = new Transaction({
    packetHash,
    senderVpa: instruction.senderVpa,
    receiverVpa: instruction.receiverVpa,
    amount: instruction.amount,
    signedAt: new Date(instruction.signedAt),
    settledAt: new Date(),
    bridgeNodeId,
    hopCount,
    status: 'REJECTED',
  });
  await tx.save({ session });
  return tx;
}

module.exports = { settle };
