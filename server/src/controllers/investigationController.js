const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');
const Alert = require('../models/Alert');
const InvestigationLog = require('../models/InvestigationLog');
const {
  getRuntimeFraudConfig,
  buildSharingTimeline,
  buildFraudNetworkGraph,
} = require('../services/fraudDetectionService');
const { sanitizeText } = require('../utils/sanitize');
const { streamInvestigationPdf } = require('../services/exportService');

const resolveTransaction = async (identifier) => {
  if (mongoose.Types.ObjectId.isValid(identifier)) {
    const byId = await Transaction.findById(identifier);
    if (byId) return byId;
  }
  return Transaction.findOne({ transactionId: String(identifier).trim().toUpperCase() });
};

/**
 * @desc    Get list of suspicious/high-risk transactions queued for investigation
 * @route   GET /api/investigations/queue
 * @access  Private (Admin, Analyst)
 */
const getInvestigationQueue = async (req, res, next) => {
  try {
    const transactions = await Transaction.find({
      $or: [
        { riskLevel: { $in: ['High', 'Medium'] } },
        { status: { $in: ['Flagged', 'Under Review', 'Confirmed Fraud'] } },
      ],
    })
      .sort({ riskScore: -1, timestamp: -1 })
      .limit(50)
      .lean();

    const txIds = transactions.map((t) => t._id);

    const [alerts, logCounts] = await Promise.all([
      Alert.find({ transaction: { $in: txIds } })
        .populate('assignedTo', 'name email role')
        .lean(),
      InvestigationLog.aggregate([
        { $match: { transaction: { $in: txIds } } },
        { $group: { _id: '$transaction', count: { $sum: 1 } } },
      ]),
    ]);

    const alertByTx = new Map(alerts.map((a) => [String(a.transaction), a]));
    const logCountByTx = new Map(logCounts.map((l) => [String(l._id), l.count]));

    const queue = transactions.map((tx) => ({
      ...tx,
      alert: alertByTx.get(String(tx._id)) || null,
      investigationLogCount: logCountByTx.get(String(tx._id)) || 0,
    }));

    return res.status(200).json({
      success: true,
      data: queue,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get full investigation workspace payload for a transaction
 * @route   GET /api/investigations/:transactionId
 * @access  Private (Admin, Analyst)
 */
const getInvestigationDetails = async (req, res, next) => {
  try {
    const transaction = await resolveTransaction(req.params.transactionId);
    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: 'Transaction not found for investigation.',
      });
    }

    const runtimeConfig = await getRuntimeFraudConfig();

    const [alert, logs, customerTransactions, sharingTimeline] = await Promise.all([
      Alert.findOne({ transaction: transaction._id })
        .populate('assignedTo', 'name email role')
        .lean(),
      InvestigationLog.find({ transaction: transaction._id })
        .sort({ createdAt: -1 })
        .populate('investigator', 'name email role department')
        .lean(),
      Transaction.find({ customerId: transaction.customerId })
        .sort({ timestamp: -1 })
        .limit(30)
        .lean(),
      buildSharingTimeline(transaction, runtimeConfig),
    ]);

    const sharedDeviceAccounts = sharingTimeline.relatedCustomerAccounts || [];
    const sharedIpAccounts = sharingTimeline.sharedIp?.relatedCustomerAccounts || [];
    const networkGraph = buildFraudNetworkGraph(transaction, customerTransactions, sharingTimeline);

    const priorTransactions = customerTransactions.filter(
      (tx) => String(tx._id) !== String(transaction._id)
    );
    const totalPrior = priorTransactions.length;
    const avgAmount =
      totalPrior > 0
        ? priorTransactions.reduce((sum, tx) => sum + tx.amount, 0) / totalPrior
        : 0;
    const maxAmount =
      totalPrior > 0 ? Math.max(...priorTransactions.map((tx) => tx.amount)) : 0;

    return res.status(200).json({
      success: true,
      data: {
        transaction,
        alert,
        logs,
        customerHistory: customerTransactions,
        customerBaseline: {
          priorTransactionCount: totalPrior,
          averageAmount: avgAmount,
          maxAmount,
          knownDevices: [...new Set(priorTransactions.map((tx) => tx.deviceId))],
          knownLocations: [...new Set(priorTransactions.map((tx) => tx.location))],
        },
        networkContext: {
          sharedDeviceAccounts,
          sharedIpAccounts,
          deviceWindowHours: runtimeConfig.rules.SHARED_DEVICE.windowHours,
          ipWindowHours: runtimeConfig.rules.SHARED_IP.windowHours,
        },
        sharingTimeline,
        networkGraph,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Add investigation note and/or record decision
 * @route   POST /api/investigations/:transactionId/logs
 * @access  Private (Admin, Analyst)
 */
const addInvestigationLog = async (req, res, next) => {
  try {
    const transaction = await resolveTransaction(req.params.transactionId);
    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: 'Transaction not found.',
      });
    }

    const actionType = req.body.actionType || 'Note';
    const decision = req.body.decision || 'Pending';
    const notes = sanitizeText(req.body.notes);

    const alert = await Alert.findOne({ transaction: transaction._id });
    const previousStatus = transaction.status;
    let newStatus = transaction.status;

    if (decision === 'Confirmed Fraud') {
      newStatus = 'Confirmed Fraud';
    } else if (decision === 'False Positive' || decision === 'Cleared') {
      newStatus = 'Cleared';
    } else if (decision === 'Escalated') {
      newStatus = 'Flagged';
    }

    if (newStatus !== previousStatus) {
      transaction.status = newStatus;
      await transaction.save();
    }

    if (alert) {
      const alertStatusMap = {
        'Confirmed Fraud': 'Confirmed Fraud',
        'False Positive': 'False Positive',
        Cleared: 'Resolved',
        Escalated: 'Investigating',
      };
      if (alertStatusMap[decision]) {
        alert.status = alertStatusMap[decision];
        alert.isRead = true;
        if (!alert.readAt) alert.readAt = new Date();
        if (['Confirmed Fraud', 'False Positive', 'Resolved'].includes(alert.status)) {
          alert.resolvedAt = new Date();
        } else {
          alert.resolvedAt = null;
        }
        await alert.save();
      } else if (alert.status === 'Open') {
        alert.status = 'Investigating';
        alert.isRead = true;
        if (!alert.readAt) alert.readAt = new Date();
        await alert.save();
      }
    }

    const logEntry = await InvestigationLog.create({
      transaction: transaction._id,
      alert: alert ? alert._id : null,
      investigator: req.user._id,
      actionType,
      decision,
      notes,
      previousStatus,
      newStatus,
    });

    const populatedLog = await InvestigationLog.findById(logEntry._id)
      .populate('investigator', 'name email role department')
      .lean();

    return res.status(201).json({
      success: true,
      message: 'Investigation action recorded.',
      data: {
        log: populatedLog,
        transaction,
        alert,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Export PDF investigation report for a transaction
 * @route   GET /api/investigations/:transactionId/export/pdf
 * @access  Private (Admin, Analyst)
 */
const exportInvestigationPdf = async (req, res, next) => {
  try {
    const transaction = await resolveTransaction(req.params.transactionId);
    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: 'Transaction not found for PDF export.',
      });
    }

    const [alert, logs] = await Promise.all([
      Alert.findOne({ transaction: transaction._id }).lean(),
      InvestigationLog.find({ transaction: transaction._id })
        .sort({ createdAt: 1 })
        .populate('investigator', 'name role')
        .lean(),
    ]);

    return streamInvestigationPdf(res, { transaction, alert, logs });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getInvestigationQueue,
  getInvestigationDetails,
  addInvestigationLog,
  exportInvestigationPdf,
};
