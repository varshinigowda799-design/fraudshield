const Transaction = require('../models/Transaction');
const Alert = require('../models/Alert');
const InvestigationLog = require('../models/InvestigationLog');
const fraudConfig = require('../config/fraudConfig');
const { generateReadableId } = require('../utils/sanitize');

/**
 * Classifies numeric risk score (0-100) into Low, Medium, or High risk.
 */
const classifyRiskLevel = (score) => {
  if (score >= fraudConfig.thresholds.highMin) return 'High';
  if (score > fraudConfig.thresholds.lowMax) return 'Medium';
  return 'Low';
};

/**
 * Determines initial transaction status from risk level.
 * Note: Flagged transactions are NEVER automatically marked as 'Confirmed Fraud';
 * a human analyst/admin must confirm fraud after investigation.
 */
const getInitialStatusForRisk = (riskLevel) => {
  if (riskLevel === 'High') return 'Flagged';
  if (riskLevel === 'Medium') return 'Under Review';
  return 'Approved';
};

/**
 * Pure scoring evaluator that computes explainable fraud risk score and triggered rules
 * given a candidate transaction and the customer's prior transaction history.
 *
 * @param {Object} txData - Candidate transaction attributes
 * @param {Array<Object>} priorTransactions - Customer's previous transactions
 * @param {Object} [configOverride] - Optional threshold overrides for testing
 */
const evaluateRulesAgainstHistory = (txData, priorTransactions = [], configOverride = fraudConfig) => {
  const { rules, thresholds } = configOverride;
  const triggeredRules = [];
  let rawScore = 0;

  const txTimestamp = txData.timestamp ? new Date(txData.timestamp) : new Date();
  const amount = Number(txData.amount);
  const hasHistory = priorTransactions.length > 0;

  // Rule 1: Unusually high transaction amount (+30 pts)
  // Missing history is NOT treated as fraud; only extreme standalone amounts trigger when no history exists.
  if (hasHistory) {
    const totalPriorAmount = priorTransactions.reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
    const avgAmount = totalPriorAmount / priorTransactions.length;
    const dynamicThreshold = Math.max(
      avgAmount * rules.HIGH_AMOUNT.multiplier,
      rules.HIGH_AMOUNT.minThresholdWithHistory
    );

    if (amount >= dynamicThreshold) {
      rawScore += rules.HIGH_AMOUNT.points;
      triggeredRules.push({
        ruleCode: rules.HIGH_AMOUNT.code,
        ruleName: rules.HIGH_AMOUNT.name,
        points: rules.HIGH_AMOUNT.points,
        description: `Amount ($${amount.toFixed(2)}) exceeds ${rules.HIGH_AMOUNT.multiplier}x historical average ($${avgAmount.toFixed(2)}) and $${rules.HIGH_AMOUNT.minThresholdWithHistory} floor.`,
      });
    }
  } else if (amount >= rules.HIGH_AMOUNT.extremeThresholdNoHistory) {
    rawScore += rules.HIGH_AMOUNT.points;
    triggeredRules.push({
      ruleCode: rules.HIGH_AMOUNT.code,
      ruleName: rules.HIGH_AMOUNT.name,
      points: rules.HIGH_AMOUNT.points,
      description: `Amount ($${amount.toFixed(2)}) exceeds standalone ceiling ($${rules.HIGH_AMOUNT.extremeThresholdNoHistory}) with no prior baseline.`,
    });
  }

  // Rule 2: Multiple rapid transactions (+25 pts)
  const windowMs = rules.RAPID_TRANSACTIONS.windowMinutes * 60 * 1000;
  const windowStart = new Date(txTimestamp.getTime() - windowMs);
  const recentTxCount = priorTransactions.filter((tx) => {
    const t = new Date(tx.timestamp).getTime();
    return t >= windowStart.getTime() && t <= txTimestamp.getTime();
  }).length;

  if (recentTxCount >= rules.RAPID_TRANSACTIONS.minPriorCountInWindow) {
    rawScore += rules.RAPID_TRANSACTIONS.points;
    triggeredRules.push({
      ruleCode: rules.RAPID_TRANSACTIONS.code,
      ruleName: rules.RAPID_TRANSACTIONS.name,
      points: rules.RAPID_TRANSACTIONS.points,
      description: `${recentTxCount} prior transactions occurred within ${rules.RAPID_TRANSACTIONS.windowMinutes} minutes (threshold: ${rules.RAPID_TRANSACTIONS.minPriorCountInWindow}).`,
    });
  }

  // Rule 3: New device detected (+15 pts) - only evaluated when customer has prior device history
  if (hasHistory) {
    const normalizedDevice = String(txData.deviceId || '').trim().toLowerCase();
    const knownDevices = new Set(
      priorTransactions
        .map((tx) => String(tx.deviceId || '').trim().toLowerCase())
        .filter(Boolean)
    );
    if (normalizedDevice && knownDevices.size > 0 && !knownDevices.has(normalizedDevice)) {
      rawScore += rules.NEW_DEVICE.points;
      triggeredRules.push({
        ruleCode: rules.NEW_DEVICE.code,
        ruleName: rules.NEW_DEVICE.name,
        points: rules.NEW_DEVICE.points,
        description: `Device "${txData.deviceId}" has not been observed in customer's previous ${priorTransactions.length} transactions.`,
      });
    }
  }

  // Rule 4: New location detected (+20 pts) - only evaluated when customer has prior location history
  if (hasHistory) {
    const normalizedLocation = String(txData.location || '').trim().toLowerCase();
    const knownLocations = new Set(
      priorTransactions
        .map((tx) => String(tx.location || '').trim().toLowerCase())
        .filter(Boolean)
    );
    if (normalizedLocation && knownLocations.size > 0 && !knownLocations.has(normalizedLocation)) {
      rawScore += rules.NEW_LOCATION.points;
      triggeredRules.push({
        ruleCode: rules.NEW_LOCATION.code,
        ruleName: rules.NEW_LOCATION.name,
        points: rules.NEW_LOCATION.points,
        description: `Location "${txData.location}" differs from previously recorded customer locations.`,
      });
    }
  }

  // Rule 5: Unusual transaction time (+10 pts) - configurable UTC hour window
  const hourUtc = txTimestamp.getUTCHours();
  const { startHour, endHour } = rules.UNUSUAL_TIME;
  const inUnusualWindow =
    startHour <= endHour
      ? hourUtc >= startHour && hourUtc < endHour
      : hourUtc >= startHour || hourUtc < endHour;

  if (inUnusualWindow) {
    rawScore += rules.UNUSUAL_TIME.points;
    triggeredRules.push({
      ruleCode: rules.UNUSUAL_TIME.code,
      ruleName: rules.UNUSUAL_TIME.name,
      points: rules.UNUSUAL_TIME.points,
      description: `Transaction occurred at ${String(hourUtc).padStart(2, '0')}:00 UTC, within unusual activity hours (${String(startHour).padStart(2, '0')}:00–${String(endHour).padStart(2, '0')}:00 UTC).`,
    });
  }

  const riskScore = Math.min(thresholds.maxScore, rawScore);
  const riskLevel = classifyRiskLevel(riskScore);

  return {
    riskScore,
    riskLevel,
    recommendedStatus: getInitialStatusForRisk(riskLevel),
    triggeredRules,
    priorTransactionCount: priorTransactions.length,
  };
};

/**
 * Queries MongoDB for customer's historical transactions and evaluates fraud risk.
 */
const analyzeTransactionRisk = async (txData, excludeTransactionId = null) => {
  const txTimestamp = txData.timestamp ? new Date(txData.timestamp) : new Date();
  const query = {
    customerId: String(txData.customerId).trim().toUpperCase(),
    timestamp: { $lte: txTimestamp },
  };

  if (excludeTransactionId) {
    query._id = { $ne: excludeTransactionId };
  }

  const priorTransactions = await Transaction.find(query)
    .select('amount deviceId location timestamp')
    .sort({ timestamp: -1 })
    .limit(200)
    .lean();

  return evaluateRulesAgainstHistory(txData, priorTransactions);
};

/**
 * Builds human-readable alert reason strings from triggered rules or re-scored state.
 */
const buildAlertReasons = (transaction) => {
  const ruleReasons = (transaction.triggeredRules || []).map(
    (rule) => `${rule.ruleName} (+${rule.points}): ${rule.description}`
  );
  if (ruleReasons.length > 0) {
    return ruleReasons;
  }
  if (transaction.riskLevel === 'High') {
    return ['High cumulative risk score detected'];
  }
  return [
    `Re-evaluated as ${transaction.riskLevel} Risk (score ${transaction.riskScore}); high-risk thresholds no longer triggered.`,
  ];
};

/**
 * Synchronizes the linked Alert whenever a transaction is created or re-scored:
 * - Creates a duplicate-safe Alert when High Risk and none exists.
 * - Updates severity, riskScore, and reasons on any existing linked Alert.
 * - Resolves stale Open/Investigating alerts when risk drops to Low or Medium.
 * - Reopens a Resolved alert if risk escalates back to High.
 * - Preserves all human investigation history and appends a System audit entry on changes.
 */
const syncAlertForTransaction = async (
  transaction,
  { actorId = null, previousRiskScore = null, previousRiskLevel = null } = {}
) => {
  if (!transaction) {
    return { alert: null, created: false, updated: false };
  }

  const reasons = buildAlertReasons(transaction);
  const existingAlert = await Alert.findOne({ transaction: transaction._id });

  if (!existingAlert) {
    if (transaction.riskLevel !== 'High') {
      return { alert: null, created: false, updated: false };
    }

    try {
      const alert = await Alert.create({
        alertId: generateReadableId('ALT'),
        transaction: transaction._id,
        customerId: transaction.customerId,
        severity: transaction.riskLevel,
        riskScore: transaction.riskScore,
        reasons,
        status: 'Open',
        isRead: false,
      });
      return { alert, created: true, updated: false };
    } catch (error) {
      // Handle concurrent duplicate creation gracefully via unique index
      if (error.code === 11000) {
        const duplicateSafeAlert = await Alert.findOne({ transaction: transaction._id });
        return { alert: duplicateSafeAlert, created: false, updated: false };
      }
      throw error;
    }
  }

  const prevStatus = existingAlert.status;
  const prevScore = existingAlert.riskScore;
  const prevSeverity = existingAlert.severity;
  const prevReasonsJson = JSON.stringify(existingAlert.reasons || []);

  existingAlert.severity = transaction.riskLevel;
  existingAlert.riskScore = transaction.riskScore;
  existingAlert.reasons = reasons;

  const isHumanFinalVerdict = ['Confirmed Fraud', 'False Positive'].includes(prevStatus);

  if (transaction.riskLevel === 'High') {
    if (prevStatus === 'Resolved') {
      existingAlert.status = 'Open';
      existingAlert.resolvedAt = null;
      existingAlert.isRead = false;
      existingAlert.readAt = null;
    }
  } else if (!isHumanFinalVerdict && prevStatus !== 'Resolved') {
    // Prevent misleading stale Open/Investigating alerts after risk drops to Low or Medium
    existingAlert.status = 'Resolved';
    existingAlert.resolvedAt = new Date();
    existingAlert.isRead = true;
    if (!existingAlert.readAt) {
      existingAlert.readAt = new Date();
    }
  }

  const hasChanges =
    prevScore !== existingAlert.riskScore ||
    prevSeverity !== existingAlert.severity ||
    prevStatus !== existingAlert.status ||
    prevReasonsJson !== JSON.stringify(existingAlert.reasons);

  if (!hasChanges) {
    return { alert: existingAlert, created: false, updated: false };
  }

  await existingAlert.save();

  const investigatorId = actorId || transaction.createdBy;
  if (investigatorId) {
    const fromLevel = previousRiskLevel ?? prevSeverity;
    const fromScore = previousRiskScore ?? prevScore;
    const statusNote =
      prevStatus !== existingAlert.status
        ? ` Alert status changed from "${prevStatus}" to "${existingAlert.status}".`
        : '';

    const decisionMap = {
      'Confirmed Fraud': 'Confirmed Fraud',
      'False Positive': 'False Positive',
      Resolved: 'Cleared',
    };

    await InvestigationLog.create({
      transaction: transaction._id,
      alert: existingAlert._id,
      investigator: investigatorId,
      actionType: 'System',
      decision: decisionMap[existingAlert.status] || 'Pending',
      notes: `Transaction re-scored from ${fromLevel} (${fromScore}) to ${transaction.riskLevel} (${transaction.riskScore}). Alert synchronized.${statusNote}`,
      previousStatus: prevStatus,
      newStatus: existingAlert.status,
    });
  }

  return { alert: existingAlert, created: false, updated: true };
};

/**
 * Backwards-compatible helper for creating/synchronizing alerts on transaction scoring.
 */
const ensureAlertForHighRiskTransaction = async (transaction, options = {}) =>
  syncAlertForTransaction(transaction, options);

module.exports = {
  classifyRiskLevel,
  getInitialStatusForRisk,
  evaluateRulesAgainstHistory,
  analyzeTransactionRisk,
  buildAlertReasons,
  syncAlertForTransaction,
  ensureAlertForHighRiskTransaction,
};
