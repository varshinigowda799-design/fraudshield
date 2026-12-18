const Transaction = require('../models/Transaction');
const Alert = require('../models/Alert');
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
 * Automatically creates an alert for high-risk transactions while preventing duplicates.
 */
const ensureAlertForHighRiskTransaction = async (transaction) => {
  if (!transaction || transaction.riskLevel !== 'High') {
    return { alert: null, created: false };
  }

  const existingAlert = await Alert.findOne({ transaction: transaction._id });
  if (existingAlert) {
    return { alert: existingAlert, created: false };
  }

  const reasons = (transaction.triggeredRules || []).map(
    (rule) => `${rule.ruleName} (+${rule.points}): ${rule.description}`
  );

  try {
    const alert = await Alert.create({
      alertId: generateReadableId('ALT'),
      transaction: transaction._id,
      customerId: transaction.customerId,
      severity: transaction.riskLevel,
      riskScore: transaction.riskScore,
      reasons: reasons.length > 0 ? reasons : ['High cumulative risk score detected'],
      status: 'Open',
      isRead: false,
    });
    return { alert, created: true };
  } catch (error) {
    // Handle concurrent duplicate creation gracefully via unique index
    if (error.code === 11000) {
      const duplicateSafeAlert = await Alert.findOne({ transaction: transaction._id });
      return { alert: duplicateSafeAlert, created: false };
    }
    throw error;
  }
};

module.exports = {
  classifyRiskLevel,
  getInitialStatusForRisk,
  evaluateRulesAgainstHistory,
  analyzeTransactionRisk,
  ensureAlertForHighRiskTransaction,
};
