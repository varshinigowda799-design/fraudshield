const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');
const Alert = require('../models/Alert');
const {
  analyzeTransactionRisk,
  syncAlertForTransaction,
  buildSharingTimeline,
  buildFraudNetworkGraph,
} = require('../services/fraudDetectionService');
const { escapeRegex, sanitizeText, generateReadableId } = require('../utils/sanitize');
const { buildTransactionsCsv } = require('../services/exportService');

/**
 * Helper to look up a transaction by MongoDB _id or transactionId code.
 */
const findTransactionByIdentifier = async (identifier) => {
  if (mongoose.Types.ObjectId.isValid(identifier)) {
    const byId = await Transaction.findById(identifier);
    if (byId) return byId;
  }
  return Transaction.findOne({ transactionId: String(identifier).trim().toUpperCase() });
};

/**
 * @desc    List transactions with search, filters, sorting, and pagination
 * @route   GET /api/transactions
 * @access  Private (Admin, Analyst)
 */
const getTransactions = async (req, res, next) => {
  try {
    const {
      search = '',
      riskLevel,
      status,
      transactionType,
      customerId,
      startDate,
      endDate,
      sortBy = 'timestamp',
      sortOrder = 'desc',
      page = 1,
      limit = 10,
    } = req.query;

    const query = {};

    if (search.trim()) {
      const safeSearch = new RegExp(escapeRegex(search.trim()), 'i');
      query.$or = [
        { transactionId: safeSearch },
        { customerId: safeSearch },
        { location: safeSearch },
        { deviceId: safeSearch },
      ];
    }

    if (riskLevel && ['Low', 'Medium', 'High'].includes(riskLevel)) {
      query.riskLevel = riskLevel;
    }

    if (
      status &&
      ['Approved', 'Under Review', 'Flagged', 'Confirmed Fraud', 'Cleared', 'Blocked'].includes(
        status
      )
    ) {
      query.status = status;
    }

    if (
      transactionType &&
      ['Transfer', 'Payment', 'Withdrawal', 'Purchase', 'Deposit'].includes(transactionType)
    ) {
      query.transactionType = transactionType;
    }

    if (customerId && customerId.trim()) {
      query.customerId = customerId.trim().toUpperCase();
    }

    if (startDate || endDate) {
      query.timestamp = {};
      if (startDate) {
        query.timestamp.$gte = new Date(startDate);
      }
      if (endDate) {
        const end = new Date(endDate);
        if (endDate.length <= 10) {
          end.setUTCHours(23, 59, 59, 999);
        }
        query.timestamp.$lte = end;
      }
    }

    const allowedSortFields = ['timestamp', 'amount', 'riskScore', 'createdAt'];
    const sortField = allowedSortFields.includes(sortBy) ? sortBy : 'timestamp';
    const sortDir = sortOrder === 'asc' ? 1 : -1;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
    const skip = (pageNum - 1) * limitNum;

    const [transactions, total] = await Promise.all([
      Transaction.find(query)
        .sort({ [sortField]: sortDir, _id: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate('createdBy', 'name email role')
        .lean(),
      Transaction.countDocuments(query),
    ]);

    return res.status(200).json({
      success: true,
      data: transactions,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.max(1, Math.ceil(total / limitNum)),
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get single transaction details and linked alert
 * @route   GET /api/transactions/:id
 * @access  Private (Admin, Analyst)
 */
const getTransactionById = async (req, res, next) => {
  try {
    const transaction = await findTransactionByIdentifier(req.params.id);
    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: 'Transaction not found.',
      });
    }

    const [alert, customerTxCount, customerHistory, sharingTimeline] = await Promise.all([
      Alert.findOne({ transaction: transaction._id })
        .populate('assignedTo', 'name email role')
        .lean(),
      Transaction.countDocuments({ customerId: transaction.customerId }),
      Transaction.find({ customerId: transaction.customerId })
        .select('transactionId customerId deviceId ipAddress location amount riskScore riskLevel status timestamp')
        .sort({ timestamp: -1 })
        .limit(20)
        .lean(),
      buildSharingTimeline(transaction),
    ]);

    const networkGraph = buildFraudNetworkGraph(transaction, customerHistory, sharingTimeline);

    return res.status(200).json({
      success: true,
      data: {
        transaction,
        alert,
        customerTransactionCount: customerTxCount,
        sharingTimeline,
        networkGraph,
      },
    });
  } catch (error) {
    return next(error);
  }
};

const parseOptionalCoordinate = (val) => {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
};

/**
 * @desc    Create a transaction, run explainable fraud scoring, and generate high-risk alert if needed
 * @route   POST /api/transactions
 * @access  Private (Admin, Analyst)
 */
const createTransaction = async (req, res, next) => {
  try {
    const transactionId = req.body.transactionId
      ? sanitizeText(req.body.transactionId).toUpperCase()
      : generateReadableId('TXN');
    const customerId = sanitizeText(req.body.customerId).toUpperCase();
    const amount = Number(req.body.amount);
    const { transactionType } = req.body;
    const location = sanitizeText(req.body.location);
    const latitude = parseOptionalCoordinate(req.body.latitude);
    const longitude = parseOptionalCoordinate(req.body.longitude);
    const deviceId = sanitizeText(req.body.deviceId);
    const ipAddress = sanitizeText(req.body.ipAddress || '');
    const timestamp = req.body.timestamp ? new Date(req.body.timestamp) : new Date();
    const notes = sanitizeText(req.body.notes || '');

    const riskAnalysis = await analyzeTransactionRisk({
      customerId,
      amount,
      transactionType,
      location,
      latitude,
      longitude,
      deviceId,
      ipAddress,
      timestamp,
    });

    const transaction = await Transaction.create({
      transactionId,
      customerId,
      amount,
      transactionType,
      location,
      latitude,
      longitude,
      deviceId,
      ipAddress,
      timestamp,
      riskScore: riskAnalysis.riskScore,
      riskLevel: riskAnalysis.riskLevel,
      status: riskAnalysis.recommendedStatus,
      triggeredRules: riskAnalysis.triggeredRules,
      notes,
      createdBy: req.user._id,
    });

    const { alert, created: alertCreated } = await syncAlertForTransaction(transaction, {
      actorId: req.user._id,
    });

    return res.status(201).json({
      success: true,
      message: alertCreated
        ? 'Transaction recorded. High-risk activity detected and security alert generated.'
        : 'Transaction recorded and analyzed successfully.',
      data: {
        transaction,
        alert,
        alertCreated,
        riskAnalysis,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Edit permitted transaction fields (Admin only) and re-evaluate risk if core attributes changed
 * @route   PUT /api/transactions/:id
 * @access  Private (Admin)
 */
const updateTransaction = async (req, res, next) => {
  try {
    const transaction = await findTransactionByIdentifier(req.params.id);
    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: 'Transaction not found.',
      });
    }

    const {
      amount,
      transactionType,
      location,
      latitude,
      longitude,
      deviceId,
      ipAddress,
      status,
      notes,
    } = req.body;
    const previousRiskScore = transaction.riskScore;
    const previousRiskLevel = transaction.riskLevel;
    let shouldReanalyze = false;

    if (amount !== undefined && Number(amount) !== transaction.amount) {
      transaction.amount = Number(amount);
      shouldReanalyze = true;
    }
    if (transactionType !== undefined) {
      transaction.transactionType = transactionType;
    }
    if (location !== undefined && sanitizeText(location) !== transaction.location) {
      transaction.location = sanitizeText(location);
      shouldReanalyze = true;
    }
    if (latitude !== undefined) {
      const parsedLat = parseOptionalCoordinate(latitude);
      if (parsedLat !== transaction.latitude) {
        transaction.latitude = parsedLat;
        shouldReanalyze = true;
      }
    }
    if (longitude !== undefined) {
      const parsedLon = parseOptionalCoordinate(longitude);
      if (parsedLon !== transaction.longitude) {
        transaction.longitude = parsedLon;
        shouldReanalyze = true;
      }
    }
    if (deviceId !== undefined && sanitizeText(deviceId) !== transaction.deviceId) {
      transaction.deviceId = sanitizeText(deviceId);
      shouldReanalyze = true;
    }
    if (ipAddress !== undefined && sanitizeText(ipAddress) !== transaction.ipAddress) {
      transaction.ipAddress = sanitizeText(ipAddress);
      shouldReanalyze = true;
    }
    if (notes !== undefined) {
      transaction.notes = sanitizeText(notes);
    }

    if (shouldReanalyze) {
      const riskAnalysis = await analyzeTransactionRisk(
        {
          customerId: transaction.customerId,
          amount: transaction.amount,
          transactionType: transaction.transactionType,
          location: transaction.location,
          latitude: transaction.latitude,
          longitude: transaction.longitude,
          deviceId: transaction.deviceId,
          ipAddress: transaction.ipAddress,
          timestamp: transaction.timestamp,
        },
        transaction._id
      );

      transaction.riskScore = riskAnalysis.riskScore;
      transaction.riskLevel = riskAnalysis.riskLevel;
      transaction.triggeredRules = riskAnalysis.triggeredRules;

      if (!status && !['Confirmed Fraud', 'Cleared', 'Blocked'].includes(transaction.status)) {
        transaction.status = riskAnalysis.recommendedStatus;
      }
    }

    if (status !== undefined) {
      transaction.status = status;
    }

    await transaction.save();
    const { alert } = await syncAlertForTransaction(transaction, {
      actorId: req.user._id,
      previousRiskScore,
      previousRiskLevel,
    });

    return res.status(200).json({
      success: true,
      message: 'Transaction updated successfully.',
      data: { transaction, alert },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Re-run fraud detection analysis for an existing transaction
 * @route   POST /api/transactions/:id/analyze
 * @access  Private (Admin, Analyst)
 */
const reanalyzeTransaction = async (req, res, next) => {
  try {
    const transaction = await findTransactionByIdentifier(req.params.id);
    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: 'Transaction not found.',
      });
    }

    const previousRiskScore = transaction.riskScore;
    const previousRiskLevel = transaction.riskLevel;

    const riskAnalysis = await analyzeTransactionRisk(
      {
        customerId: transaction.customerId,
        amount: transaction.amount,
        transactionType: transaction.transactionType,
        location: transaction.location,
        latitude: transaction.latitude,
        longitude: transaction.longitude,
        deviceId: transaction.deviceId,
        ipAddress: transaction.ipAddress,
        timestamp: transaction.timestamp,
      },
      transaction._id
    );

    transaction.riskScore = riskAnalysis.riskScore;
    transaction.riskLevel = riskAnalysis.riskLevel;
    transaction.triggeredRules = riskAnalysis.triggeredRules;

    if (!['Confirmed Fraud', 'Cleared', 'Blocked'].includes(transaction.status)) {
      transaction.status = riskAnalysis.recommendedStatus;
    }

    await transaction.save();
    const { alert, created, updated } = await syncAlertForTransaction(transaction, {
      actorId: req.user._id,
      previousRiskScore,
      previousRiskLevel,
    });

    return res.status(200).json({
      success: true,
      message: 'Fraud risk analysis completed.',
      data: {
        transaction,
        alert,
        alertCreated: created,
        alertUpdated: updated,
        riskAnalysis,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get customer transaction history and baseline summary
 * @route   GET /api/transactions/customer/:customerId/history
 * @access  Private (Admin, Analyst)
 */
const getCustomerHistory = async (req, res, next) => {
  try {
    const customerId = String(req.params.customerId).trim().toUpperCase();
    const history = await Transaction.find({ customerId })
      .sort({ timestamp: -1 })
      .limit(50)
      .lean();

    const totalCount = history.length;
    const totalAmount = history.reduce((sum, tx) => sum + tx.amount, 0);
    const avgAmount = totalCount > 0 ? totalAmount / totalCount : 0;
    const knownDevices = [...new Set(history.map((tx) => tx.deviceId))];
    const knownLocations = [...new Set(history.map((tx) => tx.location))];
    const highRiskCount = history.filter((tx) => tx.riskLevel === 'High').length;

    return res.status(200).json({
      success: true,
      data: {
        customerId,
        summary: {
          totalCount,
          totalAmount,
          avgAmount,
          knownDevices,
          knownLocations,
          highRiskCount,
        },
        transactions: history,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Export filtered transactions as formula-injection-safe CSV
 * @route   GET /api/transactions/export/csv
 * @access  Private (Admin, Analyst)
 */
const exportTransactionsCsv = async (req, res, next) => {
  try {
    const { search = '', riskLevel, status, startDate, endDate } = req.query;
    const query = {};

    if (search.trim()) {
      const safeSearch = new RegExp(escapeRegex(search.trim()), 'i');
      query.$or = [
        { transactionId: safeSearch },
        { location: safeSearch },
        { deviceId: safeSearch },
      ];
    }

    if (riskLevel && ['Low', 'Medium', 'High'].includes(riskLevel)) {
      query.riskLevel = riskLevel;
    }

    if (
      status &&
      ['Approved', 'Under Review', 'Flagged', 'Confirmed Fraud', 'Cleared', 'Blocked'].includes(
        status
      )
    ) {
      query.status = status;
    }

    if (startDate || endDate) {
      query.timestamp = {};
      if (startDate) query.timestamp.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        if (endDate.length <= 10) end.setUTCHours(23, 59, 59, 999);
        query.timestamp.$lte = end;
      }
    }

    const transactions = await Transaction.find(query)
      .select('transactionId amount transactionType riskScore riskLevel status location triggeredRules timestamp')
      .sort({ timestamp: -1 })
      .limit(1000)
      .lean();

    const csv = buildTransactionsCsv(transactions);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="FraudShield_Transactions.csv"');
    return res.status(200).send(csv);
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getTransactions,
  getTransactionById,
  createTransaction,
  updateTransaction,
  reanalyzeTransaction,
  getCustomerHistory,
  exportTransactionsCsv,
};
