const Transaction = require('../models/Transaction');
const Alert = require('../models/Alert');
const InvestigationLog = require('../models/InvestigationLog');
const fraudConfig = require('../config/fraudConfig');
const { escapeRegex, generateReadableId } = require('../utils/sanitize');

const EARTH_RADIUS_KM = 6371;

const toRadians = (degrees) => (degrees * Math.PI) / 180;

/**
 * Checks whether a transaction object carries valid numeric latitude and longitude coordinates.
 */
const hasValidCoordinates = (tx) => {
  if (!tx) return false;
  if (tx.latitude === null || tx.latitude === undefined || tx.latitude === '') return false;
  if (tx.longitude === null || tx.longitude === undefined || tx.longitude === '') return false;

  const lat = Number(tx.latitude);
  const lon = Number(tx.longitude);
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
};

/**
 * Calculates great-circle geographical distance in kilometers using the Haversine formula.
 */
const calculateHaversineDistanceKm = (lat1, lon1, lat2, lon2) => {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
};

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
 * Evaluates geo-velocity / impossible travel between the candidate transaction and prior geo-located transactions.
 */
const evaluateGeoVelocityRule = (txData, priorTransactions, txTimestamp, geoRule) => {
  if (!geoRule || !hasValidCoordinates(txData) || priorTransactions.length === 0) {
    return null;
  }

  const currentLat = Number(txData.latitude);
  const currentLon = Number(txData.longitude);
  const lookbackMs = geoRule.maxLookbackHours * 60 * 60 * 1000;
  const earliestAllowedMs = txTimestamp.getTime() - lookbackMs;

  const geoCandidates = priorTransactions
    .filter((tx) => {
      if (!hasValidCoordinates(tx)) return false;
      const t = new Date(tx.timestamp).getTime();
      return Number.isFinite(t) && t <= txTimestamp.getTime() && t >= earliestAllowedMs;
    })
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  let anomalousLeg = null;

  for (const prevTx of geoCandidates) {
    const distanceKm = calculateHaversineDistanceKm(
      Number(prevTx.latitude),
      Number(prevTx.longitude),
      currentLat,
      currentLon
    );

    if (distanceKm < geoRule.minDistanceKm) {
      continue;
    }

    const elapsedMs = txTimestamp.getTime() - new Date(prevTx.timestamp).getTime();
    const elapsedHours = elapsedMs / (60 * 60 * 1000);
    const isInstantaneous = elapsedMs <= 0;
    const speedKmh = isInstantaneous ? Infinity : distanceKm / elapsedHours;

    if (speedKmh > geoRule.maxSpeedKmh) {
      anomalousLeg = {
        prevTx,
        distanceKm,
        elapsedMinutes: Math.max(0, Math.round(elapsedMs / 60000)),
        speedKmh: isInstantaneous ? null : Math.round(speedKmh),
        isInstantaneous,
      };
      break;
    }
  }

  if (!anomalousLeg) {
    return null;
  }

  const distanceText = anomalousLeg.distanceKm.toFixed(1);
  const fromPlace = anomalousLeg.prevTx.location || 'previous location';
  const toPlace = txData.location || 'current location';
  const timeText = anomalousLeg.isInstantaneous
    ? 'under 1 min (simultaneous timestamp)'
    : `${anomalousLeg.elapsedMinutes} min`;
  const speedText = anomalousLeg.isInstantaneous
    ? `instantaneous (> ${geoRule.maxSpeedKmh} km/h threshold)`
    : `${anomalousLeg.speedKmh} km/h (threshold: ${geoRule.maxSpeedKmh} km/h)`;

  return {
    ruleCode: geoRule.code,
    ruleName: geoRule.name,
    points: geoRule.points,
    description: `Travelled ${distanceText} km from "${fromPlace}" to "${toPlace}" in ${timeText} at ${speedText}.`,
    details: {
      distanceKm: Number(distanceText),
      elapsedMinutes: anomalousLeg.elapsedMinutes,
      speedKmh: anomalousLeg.speedKmh,
      maxSpeedKmh: geoRule.maxSpeedKmh,
      fromLocation: fromPlace,
      toLocation: toPlace,
    },
  };
};

/**
 * Evaluates cross-account shared device and shared IP indicators within configurable time windows.
 * Note: Shared public/NAT IP addresses alone receive a low contextual weight and are never treated as fraud by themselves.
 */
const evaluateSharedEntityRules = (
  txData,
  txTimestamp,
  networkContext = {},
  rules = fraudConfig.rules
) => {
  const triggered = [];
  const normalizedCustomerId = String(txData.customerId || '').trim().toUpperCase();

  // Shared Device Detection
  const sharedDeviceRule = rules.SHARED_DEVICE;
  const normalizedDevice = String(txData.deviceId || '').trim().toLowerCase();
  if (sharedDeviceRule && normalizedDevice) {
    const deviceWindowStart = txTimestamp.getTime() - sharedDeviceRule.windowHours * 60 * 60 * 1000;
    const otherDeviceCustomers = [
      ...new Set(
        (networkContext.sharedDeviceTransactions || [])
          .filter((tx) => {
            const cust = String(tx.customerId || '').trim().toUpperCase();
            const dev = String(tx.deviceId || '').trim().toLowerCase();
            const ts = new Date(tx.timestamp).getTime();
            return (
              cust &&
              cust !== normalizedCustomerId &&
              dev === normalizedDevice &&
              ts >= deviceWindowStart &&
              ts <= txTimestamp.getTime()
            );
          })
          .map((tx) => String(tx.customerId).trim().toUpperCase())
      ),
    ];

    if (otherDeviceCustomers.length >= sharedDeviceRule.minOtherCustomers) {
      const sampleAccounts = otherDeviceCustomers.slice(0, 3).join(', ');
      const suffix = otherDeviceCustomers.length > 3 ? ', ...' : '';
      triggered.push({
        ruleCode: sharedDeviceRule.code,
        ruleName: sharedDeviceRule.name,
        points: sharedDeviceRule.points,
        description: `Device "${txData.deviceId}" was shared with ${otherDeviceCustomers.length} other account(s) (${sampleAccounts}${suffix}) within ${sharedDeviceRule.windowHours}h.`,
        details: {
          deviceId: txData.deviceId,
          otherCustomerCount: otherDeviceCustomers.length,
          otherCustomers: otherDeviceCustomers.slice(0, 5),
          windowHours: sharedDeviceRule.windowHours,
        },
      });
    }
  }

  // Shared IP Detection (contextual weight to avoid false fraud labels on public/NAT IPs)
  const sharedIpRule = rules.SHARED_IP;
  const trimmedIp = String(txData.ipAddress || '').trim();
  const isIgnoredIp = !trimmedIp || trimmedIp === '0.0.0.0' || trimmedIp === '::';
  if (sharedIpRule && !isIgnoredIp) {
    const ipWindowStart = txTimestamp.getTime() - sharedIpRule.windowHours * 60 * 60 * 1000;
    const burstWindowStart = txTimestamp.getTime() - sharedIpRule.burstWindowMinutes * 60 * 1000;

    const matchingIpTxs = (networkContext.sharedIpTransactions || []).filter((tx) => {
      const cust = String(tx.customerId || '').trim().toUpperCase();
      const ip = String(tx.ipAddress || '').trim();
      const ts = new Date(tx.timestamp).getTime();
      return (
        cust &&
        cust !== normalizedCustomerId &&
        ip === trimmedIp &&
        ts >= ipWindowStart &&
        ts <= txTimestamp.getTime()
      );
    });

    const otherIpCustomers = [
      ...new Set(matchingIpTxs.map((tx) => String(tx.customerId).trim().toUpperCase())),
    ];

    if (otherIpCustomers.length >= sharedIpRule.minOtherCustomers) {
      const burstIpCustomers = [
        ...new Set(
          matchingIpTxs
            .filter((tx) => new Date(tx.timestamp).getTime() >= burstWindowStart)
            .map((tx) => String(tx.customerId).trim().toUpperCase())
        ),
      ];

      const isBurstPattern = burstIpCustomers.length >= sharedIpRule.burstOtherCustomersThreshold;
      const points = isBurstPattern ? sharedIpRule.escalatedPoints : sharedIpRule.points;
      const sampleAccounts = otherIpCustomers.slice(0, 3).join(', ');
      const suffix = otherIpCustomers.length > 3 ? ', ...' : '';

      const description = isBurstPattern
        ? `IP "${trimmedIp}" had a rapid multi-account burst (${burstIpCustomers.length} other accounts within ${sharedIpRule.burstWindowMinutes} min; ${otherIpCustomers.length} total in ${sharedIpRule.windowHours}h: ${sampleAccounts}${suffix}). Contextual signal only — public/NAT IPs require corroboration.`
        : `IP "${trimmedIp}" was also used by ${otherIpCustomers.length} other account(s) (${sampleAccounts}${suffix}) within ${sharedIpRule.windowHours}h. Low-weight indicator only — public/shared Wi-Fi or carrier NAT IPs are not treated as fraud alone.`;

      triggered.push({
        ruleCode: sharedIpRule.code,
        ruleName: sharedIpRule.name,
        points,
        description,
        details: {
          ipAddress: trimmedIp,
          otherCustomerCount: otherIpCustomers.length,
          burstCustomerCount: burstIpCustomers.length,
          otherCustomers: otherIpCustomers.slice(0, 5),
          windowHours: sharedIpRule.windowHours,
          burstWindowMinutes: sharedIpRule.burstWindowMinutes,
          isBurstPattern,
        },
      });
    }
  }

  return triggered;
};

/**
 * Pure scoring evaluator that computes explainable fraud risk score and triggered rules
 * given a candidate transaction, the customer's prior transaction history, and optional cross-account network context.
 *
 * @param {Object} txData - Candidate transaction attributes
 * @param {Array<Object>} priorTransactions - Customer's previous transactions
 * @param {Object} [configOverride] - Optional threshold overrides for testing
 * @param {Object} [networkContext] - Optional cross-account shared device/IP history
 */
const evaluateRulesAgainstHistory = (
  txData,
  priorTransactions = [],
  configOverride = fraudConfig,
  networkContext = {}
) => {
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

  // Rule 6: Geo-velocity / Impossible Travel (Haversine distance vs elapsed time)
  const geoRuleResult = evaluateGeoVelocityRule(
    txData,
    priorTransactions,
    txTimestamp,
    rules.IMPOSSIBLE_TRAVEL
  );
  if (geoRuleResult) {
    rawScore += geoRuleResult.points;
    triggeredRules.push(geoRuleResult);
  }

  // Rule 7 & 8: Shared Device & Shared IP detection across multiple customer accounts
  const sharedRuleResults = evaluateSharedEntityRules(txData, txTimestamp, networkContext, rules);
  for (const rule of sharedRuleResults) {
    rawScore += rule.points;
    triggeredRules.push(rule);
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
 * Fetches cross-account transactions sharing the same deviceId or ipAddress within configurable time windows.
 */
const fetchSharedEntityTransactions = async (txData, excludeTransactionId = null) => {
  const txTimestamp = txData.timestamp ? new Date(txData.timestamp) : new Date();
  const normalizedCustomerId = String(txData.customerId || '').trim().toUpperCase();
  const trimmedDevice = String(txData.deviceId || '').trim();
  const trimmedIp = String(txData.ipAddress || '').trim();

  const deviceWindowStart = new Date(
    txTimestamp.getTime() - fraudConfig.rules.SHARED_DEVICE.windowHours * 60 * 60 * 1000
  );
  const ipWindowStart = new Date(
    txTimestamp.getTime() - fraudConfig.rules.SHARED_IP.windowHours * 60 * 60 * 1000
  );

  const excludeClause = excludeTransactionId ? { _id: { $ne: excludeTransactionId } } : {};

  const devicePromise = trimmedDevice
    ? Transaction.find({
        ...excludeClause,
        customerId: { $ne: normalizedCustomerId },
        deviceId: new RegExp(`^${escapeRegex(trimmedDevice)}$`, 'i'),
        timestamp: { $gte: deviceWindowStart, $lte: txTimestamp },
      })
        .select('customerId deviceId timestamp')
        .sort({ timestamp: -1 })
        .limit(200)
        .lean()
    : Promise.resolve([]);

  const ipPromise =
    trimmedIp && trimmedIp !== '0.0.0.0' && trimmedIp !== '::'
      ? Transaction.find({
          ...excludeClause,
          customerId: { $ne: normalizedCustomerId },
          ipAddress: trimmedIp,
          timestamp: { $gte: ipWindowStart, $lte: txTimestamp },
        })
          .select('customerId ipAddress timestamp')
          .sort({ timestamp: -1 })
          .limit(200)
          .lean()
      : Promise.resolve([]);

  const [sharedDeviceTransactions, sharedIpTransactions] = await Promise.all([
    devicePromise,
    ipPromise,
  ]);

  return { sharedDeviceTransactions, sharedIpTransactions };
};

/**
 * Queries MongoDB for customer's historical transactions and cross-account shared entities, then evaluates fraud risk.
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

  const [priorTransactions, networkContext] = await Promise.all([
    Transaction.find(query)
      .select('amount deviceId location latitude longitude timestamp')
      .sort({ timestamp: -1 })
      .limit(200)
      .lean(),
    fetchSharedEntityTransactions(txData, excludeTransactionId),
  ]);

  return evaluateRulesAgainstHistory(txData, priorTransactions, fraudConfig, networkContext);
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
  hasValidCoordinates,
  calculateHaversineDistanceKm,
  classifyRiskLevel,
  getInitialStatusForRisk,
  evaluateGeoVelocityRule,
  evaluateSharedEntityRules,
  evaluateRulesAgainstHistory,
  fetchSharedEntityTransactions,
  analyzeTransactionRisk,
  buildAlertReasons,
  syncAlertForTransaction,
  ensureAlertForHighRiskTransaction,
};
