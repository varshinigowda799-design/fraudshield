const Transaction = require('../models/Transaction');
const Alert = require('../models/Alert');
const InvestigationLog = require('../models/InvestigationLog');
const FraudRuleSettings = require('../models/FraudRuleSettings');
const User = require('../models/User');
const fraudConfig = require('../config/fraudConfig');
const { escapeRegex, generateReadableId } = require('../utils/sanitize');
const { sendHighRiskAlertEmail } = require('./emailService');

const EARTH_RADIUS_KM = 6371;

const toRadians = (degrees) => (degrees * Math.PI) / 180;

/**
 * Safely parses a date/timestamp input; returns null if missing or invalid.
 */
const parseValidTimestamp = (value) => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'boolean') return null;
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/**
 * Checks whether an object contains valid numeric latitude (-90..90) and longitude (-180..180).
 */
const hasValidCoordinates = (tx) => {
  if (!tx || typeof tx !== 'object') return false;
  if (
    tx.latitude === null ||
    tx.latitude === undefined ||
    tx.latitude === '' ||
    typeof tx.latitude === 'boolean' ||
    Array.isArray(tx.latitude)
  ) {
    return false;
  }
  if (
    tx.longitude === null ||
    tx.longitude === undefined ||
    tx.longitude === '' ||
    typeof tx.longitude === 'boolean' ||
    Array.isArray(tx.longitude)
  ) {
    return false;
  }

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
 * Clamps intermediate value between 0 and 1 to prevent floating-point domain errors.
 */
const calculateHaversineDistanceKm = (lat1, lon1, lat2, lon2) => {
  const nLat1 = Number(lat1);
  const nLon1 = Number(lon1);
  const nLat2 = Number(lat2);
  const nLon2 = Number(lon2);

  if (
    !Number.isFinite(nLat1) ||
    !Number.isFinite(nLon1) ||
    !Number.isFinite(nLat2) ||
    !Number.isFinite(nLon2)
  ) {
    return null;
  }

  const dLat = toRadians(nLat2 - nLat1);
  const dLon = toRadians(nLon2 - nLon1);
  const rawA =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(nLat1)) *
      Math.cos(toRadians(nLat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const clampedA = Math.min(1, Math.max(0, rawA));
  const c = 2 * Math.atan2(Math.sqrt(clampedA), Math.sqrt(1 - clampedA));
  return EARTH_RADIUS_KM * c;
};

/**
 * Loads persisted FraudRuleSettings from MongoDB and merges safely with defaults.
 */
const getRuntimeFraudConfig = async () => {
  try {
    const settingsDoc = await FraudRuleSettings.findOne({ key: 'default' }).lean();
    return fraudConfig.buildRuntimeConfig(settingsDoc);
  } catch {
    return fraudConfig.buildRuntimeConfig(null);
  }
};

/**
 * Classifies numeric risk score (0-100) into Low, Medium, or High risk.
 */
const classifyRiskLevel = (score, config = fraudConfig) => {
  const thresholds = config?.thresholds || fraudConfig.thresholds;
  if (score >= thresholds.highMin) return 'High';
  if (score > thresholds.lowMax) return 'Medium';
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
 * Evaluates geo-velocity / impossible travel between the candidate transaction and the
 * most recent valid previous geolocated transaction within the configured lookback window.
 */
const evaluateGeoVelocityRule = (txData, priorTransactions, txTimestamp, geoRule) => {
  if (!geoRule || geoRule.enabled === false) return null;
  if (!txTimestamp || !hasValidCoordinates(txData) || priorTransactions.length === 0) {
    return null;
  }

  const currentLat = Number(txData.latitude);
  const currentLon = Number(txData.longitude);
  const lookbackMs = Number(geoRule.maxLookbackHours) * 60 * 60 * 1000;
  const earliestAllowedMs = txTimestamp.getTime() - lookbackMs;

  // Find the most recent valid previous geolocated transaction within the lookback window
  const geoCandidates = priorTransactions
    .filter((tx) => {
      if (!hasValidCoordinates(tx)) return false;
      const parsedPrevTime = parseValidTimestamp(tx.timestamp);
      if (!parsedPrevTime) return false;
      const t = parsedPrevTime.getTime();
      return t <= txTimestamp.getTime() && t >= earliestAllowedMs;
    })
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  if (geoCandidates.length === 0) {
    return null;
  }

  const mostRecentGeoTx = geoCandidates[0];
  const prevTime = parseValidTimestamp(mostRecentGeoTx.timestamp);
  if (!prevTime) return null;

  const elapsedMs = txTimestamp.getTime() - prevTime.getTime();
  if (elapsedMs < 0) return null;

  const distanceKm = calculateHaversineDistanceKm(
    Number(mostRecentGeoTx.latitude),
    Number(mostRecentGeoTx.longitude),
    currentLat,
    currentLon
  );

  if (distanceKm === null || distanceKm < geoRule.minDistanceKm) {
    return null;
  }

  const elapsedHours = elapsedMs / (60 * 60 * 1000);
  const isInstantaneous = elapsedMs === 0;
  const speedKmh = isInstantaneous ? Infinity : distanceKm / elapsedHours;

  if (speedKmh <= geoRule.maxSpeedKmh) {
    return null;
  }

  const distanceText = distanceKm.toFixed(1);
  const elapsedMinutes = Math.max(0, Math.round(elapsedMs / 60000));
  const roundedSpeed = isInstantaneous ? null : Math.round(speedKmh);
  const fromPlace = mostRecentGeoTx.location || 'previous location';
  const toPlace = txData.location || 'current location';
  const prevTxRef =
    mostRecentGeoTx.transactionId || (mostRecentGeoTx._id ? String(mostRecentGeoTx._id) : null);

  const timeText = isInstantaneous
    ? '0 minutes (simultaneous timestamp)'
    : `${elapsedMinutes} min`;
  const speedText = isInstantaneous
    ? `instantaneous (> ${geoRule.maxSpeedKmh} km/h threshold)`
    : `${roundedSpeed} km/h (threshold: ${geoRule.maxSpeedKmh} km/h)`;

  return {
    ruleCode: geoRule.code,
    ruleName: geoRule.name,
    points: geoRule.points,
    description: `Impossible travel detected: the customer completed transactions in two distant locations ("${fromPlace}" to "${toPlace}", ${distanceText} km) within an unusually short time (${timeText}, implied speed ${speedText}).`,
    details: {
      previousTransactionId: prevTxRef,
      previousTimestamp: prevTime.toISOString(),
      distanceKm: Number(distanceText),
      elapsedMinutes,
      speedKmh: roundedSpeed,
      maxSpeedKmh: geoRule.maxSpeedKmh,
      fromLocation: fromPlace,
      toLocation: toPlace,
    },
  };
};

/**
 * Evaluates cross-account shared device and shared IP indicators within configurable time windows.
 * Note: Shared public/NAT IP addresses receive a low contextual weight and never classify fraud alone.
 */
const evaluateSharedEntityRules = (
  txData,
  txTimestamp,
  networkContext = {},
  rules = fraudConfig.rules
) => {
  const triggered = [];
  if (!txTimestamp) return triggered;

  const normalizedCustomerId = String(txData.customerId || '').trim().toUpperCase();

  // Shared Device Detection
  const sharedDeviceRule = rules.SHARED_DEVICE;
  const normalizedDevice = String(txData.deviceId || '').trim().toLowerCase();
  if (sharedDeviceRule && sharedDeviceRule.enabled !== false && normalizedDevice) {
    const deviceWindowStart = txTimestamp.getTime() - sharedDeviceRule.windowHours * 60 * 60 * 1000;
    const matchingDeviceTxs = (networkContext.sharedDeviceTransactions || [])
      .filter((tx) => {
        const cust = String(tx.customerId || '').trim().toUpperCase();
        const dev = String(tx.deviceId || '').trim().toLowerCase();
        const parsedTs = parseValidTimestamp(tx.timestamp);
        if (!cust || !parsedTs) return false;
        const ts = parsedTs.getTime();
        return (
          cust !== normalizedCustomerId &&
          dev === normalizedDevice &&
          ts >= deviceWindowStart &&
          ts <= txTimestamp.getTime()
        );
      })
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    const otherDeviceCustomers = [
      ...new Set(matchingDeviceTxs.map((tx) => String(tx.customerId).trim().toUpperCase())),
    ];
    const minOtherRequired = Math.max(
      1,
      Number(sharedDeviceRule.minOtherCustomers || (sharedDeviceRule.minDistinctAccounts || 2) - 1)
    );

    if (otherDeviceCustomers.length >= minOtherRequired) {
      const sampleAccounts = otherDeviceCustomers.slice(0, 3).join(', ');
      const suffix = otherDeviceCustomers.length > 3 ? ', ...' : '';
      const distinctAccountCount = otherDeviceCustomers.length + 1;
      const firstObserved = matchingDeviceTxs[0]?.timestamp
        ? new Date(matchingDeviceTxs[0].timestamp).toISOString()
        : txTimestamp.toISOString();
      const lastObserved = txTimestamp.toISOString();

      triggered.push({
        ruleCode: sharedDeviceRule.code,
        ruleName: sharedDeviceRule.name,
        points: sharedDeviceRule.points,
        description: `Device ID was observed across multiple customer accounts (${distinctAccountCount} distinct accounts including ${sampleAccounts}${suffix}) within the configured ${sharedDeviceRule.windowHours}h monitoring window.`,
        details: {
          deviceId: txData.deviceId,
          distinctAccountCount,
          otherCustomerCount: otherDeviceCustomers.length,
          otherCustomers: otherDeviceCustomers.slice(0, 10),
          matchingTransactions: matchingDeviceTxs.slice(-10).map((t) => ({
            transactionId: t.transactionId || null,
            customerId: String(t.customerId).trim().toUpperCase(),
            timestamp: new Date(t.timestamp).toISOString(),
          })),
          firstObserved,
          lastObserved,
          windowHours: sharedDeviceRule.windowHours,
        },
      });
    }
  }

  // Shared IP Detection (contextual evidence — never auto-proves fraud on public/NAT IPs)
  const sharedIpRule = rules.SHARED_IP;
  const trimmedIp = String(txData.ipAddress || '').trim();
  const isIgnoredIp = !trimmedIp || trimmedIp === '0.0.0.0' || trimmedIp === '::';

  if (sharedIpRule && sharedIpRule.enabled !== false && !isIgnoredIp) {
    const ipWindowStart = txTimestamp.getTime() - sharedIpRule.windowHours * 60 * 60 * 1000;
    const burstWindowStart = txTimestamp.getTime() - sharedIpRule.burstWindowMinutes * 60 * 1000;

    const matchingIpTxs = (networkContext.sharedIpTransactions || [])
      .filter((tx) => {
        const cust = String(tx.customerId || '').trim().toUpperCase();
        const ip = String(tx.ipAddress || '').trim();
        const parsedTs = parseValidTimestamp(tx.timestamp);
        if (!cust || !parsedTs) return false;
        const ts = parsedTs.getTime();
        return (
          cust !== normalizedCustomerId &&
          ip === trimmedIp &&
          ts >= ipWindowStart &&
          ts <= txTimestamp.getTime()
        );
      })
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    const otherIpCustomers = [
      ...new Set(matchingIpTxs.map((tx) => String(tx.customerId).trim().toUpperCase())),
    ];
    const minOtherIpRequired = Math.max(
      1,
      Number(sharedIpRule.minOtherCustomers || (sharedIpRule.minDistinctAccounts || 2) - 1)
    );

    if (otherIpCustomers.length >= minOtherIpRequired) {
      const burstIpCustomers = [
        ...new Set(
          matchingIpTxs
            .filter((tx) => new Date(tx.timestamp).getTime() >= burstWindowStart)
            .map((tx) => String(tx.customerId).trim().toUpperCase())
        ),
      ];

      const burstMinOther = Math.max(
        1,
        Number(
          sharedIpRule.burstOtherCustomersThreshold ||
            (sharedIpRule.burstMinDistinctAccounts || 3) - 1
        )
      );
      const isBurstPattern = burstIpCustomers.length >= burstMinOther;
      const points = isBurstPattern ? sharedIpRule.escalatedPoints : sharedIpRule.points;
      const distinctAccountCount = otherIpCustomers.length + 1;
      const sampleAccounts = otherIpCustomers.slice(0, 3).join(', ');
      const suffix = otherIpCustomers.length > 3 ? ', ...' : '';

      const description = isBurstPattern
        ? `This IP address was observed across multiple accounts in a rapid burst (${burstIpCustomers.length + 1} distinct accounts within ${sharedIpRule.burstWindowMinutes} min; ${distinctAccountCount} total in ${sharedIpRule.windowHours}h: ${sampleAccounts}${suffix}). Shared network usage may be legitimate and requires additional investigation.`
        : `This IP address was observed across multiple accounts (${distinctAccountCount} distinct accounts including ${sampleAccounts}${suffix} within ${sharedIpRule.windowHours}h). Shared network usage may be legitimate and requires additional investigation.`;

      triggered.push({
        ruleCode: sharedIpRule.code,
        ruleName: sharedIpRule.name,
        points,
        description,
        details: {
          ipAddress: trimmedIp,
          distinctAccountCount,
          otherCustomerCount: otherIpCustomers.length,
          burstCustomerCount: burstIpCustomers.length,
          otherCustomers: otherIpCustomers.slice(0, 10),
          matchingTransactions: matchingIpTxs.slice(-10).map((t) => ({
            transactionId: t.transactionId || null,
            customerId: String(t.customerId).trim().toUpperCase(),
            timestamp: new Date(t.timestamp).toISOString(),
          })),
          firstObserved: matchingIpTxs[0]?.timestamp
            ? new Date(matchingIpTxs[0].timestamp).toISOString()
            : txTimestamp.toISOString(),
          lastObserved: txTimestamp.toISOString(),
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
 * @param {Object} [configOverride] - Optional runtime config override
 * @param {Object} [networkContext] - Optional cross-account shared device/IP history
 */
const evaluateRulesAgainstHistory = (
  txData,
  priorTransactions = [],
  configOverride = fraudConfig,
  networkContext = {}
) => {
  const safeConfig =
    configOverride && configOverride.rules && configOverride.thresholds
      ? configOverride
      : fraudConfig.buildRuntimeConfig(null);
  const { rules, thresholds } = safeConfig;

  const triggeredRulesMap = new Map();
  const addTriggeredRule = (ruleObj) => {
    if (!ruleObj || !ruleObj.ruleCode || triggeredRulesMap.has(ruleObj.ruleCode)) return;
    triggeredRulesMap.set(ruleObj.ruleCode, ruleObj);
  };

  // Validate transaction timestamp safely:
  // - omitted timestamp defaults to now
  // - explicitly invalid timestamp skips time-sensitive rules without crashing
  const hasExplicitTimestamp =
    txData.timestamp !== undefined && txData.timestamp !== null && txData.timestamp !== '';
  const txTimestamp = hasExplicitTimestamp ? parseValidTimestamp(txData.timestamp) : new Date();

  const amount = Number(txData.amount);
  const validPrior = priorTransactions.filter((tx) => {
    const parsed = parseValidTimestamp(tx.timestamp);
    if (!parsed) return false;
    return txTimestamp ? parsed.getTime() <= txTimestamp.getTime() : true;
  });
  const hasHistory = validPrior.length > 0;

  // Rule 1: Unusually high transaction amount (+30 pts default)
  if (rules.HIGH_AMOUNT?.enabled !== false && Number.isFinite(amount) && amount > 0) {
    if (hasHistory) {
      const totalPriorAmount = validPrior.reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
      const avgAmount = totalPriorAmount / validPrior.length;
      const dynamicThreshold = Math.max(
        avgAmount * rules.HIGH_AMOUNT.multiplier,
        rules.HIGH_AMOUNT.minThresholdWithHistory
      );

      if (amount >= dynamicThreshold) {
        addTriggeredRule({
          ruleCode: rules.HIGH_AMOUNT.code,
          ruleName: rules.HIGH_AMOUNT.name,
          points: rules.HIGH_AMOUNT.points,
          description: `Amount ($${amount.toFixed(2)}) exceeds ${rules.HIGH_AMOUNT.multiplier}x historical average ($${avgAmount.toFixed(2)}) and $${rules.HIGH_AMOUNT.minThresholdWithHistory} floor.`,
        });
      }
    } else if (amount >= rules.HIGH_AMOUNT.extremeThresholdNoHistory) {
      addTriggeredRule({
        ruleCode: rules.HIGH_AMOUNT.code,
        ruleName: rules.HIGH_AMOUNT.name,
        points: rules.HIGH_AMOUNT.points,
        description: `Amount ($${amount.toFixed(2)}) exceeds standalone ceiling ($${rules.HIGH_AMOUNT.extremeThresholdNoHistory}) with no prior baseline.`,
      });
    }
  }

  // Rule 2: Multiple rapid transactions (+25 pts default)
  if (rules.RAPID_TRANSACTIONS?.enabled !== false && txTimestamp) {
    const windowMs = rules.RAPID_TRANSACTIONS.windowMinutes * 60 * 1000;
    const windowStart = txTimestamp.getTime() - windowMs;
    const recentTxCount = validPrior.filter((tx) => {
      const t = new Date(tx.timestamp).getTime();
      return t >= windowStart && t <= txTimestamp.getTime();
    }).length;

    if (recentTxCount >= rules.RAPID_TRANSACTIONS.minPriorCountInWindow) {
      addTriggeredRule({
        ruleCode: rules.RAPID_TRANSACTIONS.code,
        ruleName: rules.RAPID_TRANSACTIONS.name,
        points: rules.RAPID_TRANSACTIONS.points,
        description: `${recentTxCount} prior transactions occurred within ${rules.RAPID_TRANSACTIONS.windowMinutes} minutes (threshold: ${rules.RAPID_TRANSACTIONS.minPriorCountInWindow}).`,
      });
    }
  }

  // Rule 3: New device detected (+15 pts default)
  if (rules.NEW_DEVICE?.enabled !== false && hasHistory) {
    const normalizedDevice = String(txData.deviceId || '').trim().toLowerCase();
    const knownDevices = new Set(
      validPrior.map((tx) => String(tx.deviceId || '').trim().toLowerCase()).filter(Boolean)
    );
    if (normalizedDevice && knownDevices.size > 0 && !knownDevices.has(normalizedDevice)) {
      addTriggeredRule({
        ruleCode: rules.NEW_DEVICE.code,
        ruleName: rules.NEW_DEVICE.name,
        points: rules.NEW_DEVICE.points,
        description: `Device "${txData.deviceId}" has not been observed in customer's previous ${validPrior.length} transactions.`,
      });
    }
  }

  // Rule 4: New location detected (+20 pts default)
  if (rules.NEW_LOCATION?.enabled !== false && hasHistory) {
    const normalizedLocation = String(txData.location || '').trim().toLowerCase();
    const knownLocations = new Set(
      validPrior.map((tx) => String(tx.location || '').trim().toLowerCase()).filter(Boolean)
    );
    if (normalizedLocation && knownLocations.size > 0 && !knownLocations.has(normalizedLocation)) {
      addTriggeredRule({
        ruleCode: rules.NEW_LOCATION.code,
        ruleName: rules.NEW_LOCATION.name,
        points: rules.NEW_LOCATION.points,
        description: `Location "${txData.location}" differs from previously recorded customer locations.`,
      });
    }
  }

  // Rule 5: Unusual transaction time (+10 pts default)
  if (rules.UNUSUAL_TIME?.enabled !== false && txTimestamp) {
    const hourUtc = txTimestamp.getUTCHours();
    const { startHour, endHour } = rules.UNUSUAL_TIME;
    const inUnusualWindow =
      startHour <= endHour
        ? hourUtc >= startHour && hourUtc < endHour
        : hourUtc >= startHour || hourUtc < endHour;

    if (inUnusualWindow) {
      addTriggeredRule({
        ruleCode: rules.UNUSUAL_TIME.code,
        ruleName: rules.UNUSUAL_TIME.name,
        points: rules.UNUSUAL_TIME.points,
        description: `Transaction occurred at ${String(hourUtc).padStart(2, '0')}:00 UTC, within unusual activity hours (${String(startHour).padStart(2, '0')}:00–${String(endHour).padStart(2, '0')}:00 UTC).`,
      });
    }
  }

  // Rule 6: Geo-velocity / Impossible Travel
  const geoRuleResult = evaluateGeoVelocityRule(
    txData,
    validPrior,
    txTimestamp,
    rules.IMPOSSIBLE_TRAVEL
  );
  if (geoRuleResult) {
    addTriggeredRule(geoRuleResult);
  }

  // Rules 7 & 8: Shared Device & Shared IP detection across multiple accounts
  const sharedRuleResults = evaluateSharedEntityRules(txData, txTimestamp, networkContext, rules);
  for (const rule of sharedRuleResults) {
    addTriggeredRule(rule);
  }

  const triggeredRules = Array.from(triggeredRulesMap.values());
  const rawScore = triggeredRules.reduce((sum, rule) => sum + Number(rule.points || 0), 0);
  const riskScore = Math.min(thresholds.maxScore, Math.max(0, rawScore));
  const riskLevel = classifyRiskLevel(riskScore, safeConfig);

  return {
    riskScore,
    riskLevel,
    recommendedStatus: getInitialStatusForRisk(riskLevel),
    triggeredRules,
    priorTransactionCount: validPrior.length,
  };
};

/**
 * Fetches cross-account transactions sharing the same deviceId or ipAddress within configurable time windows.
 */
const fetchSharedEntityTransactions = async (
  txData,
  excludeTransactionId = null,
  runtimeConfig = null
) => {
  const config = runtimeConfig || (await getRuntimeFraudConfig());
  const txTimestamp = parseValidTimestamp(txData.timestamp) || new Date();
  const normalizedCustomerId = String(txData.customerId || '').trim().toUpperCase();
  const trimmedDevice = String(txData.deviceId || '').trim();
  const trimmedIp = String(txData.ipAddress || '').trim();

  const deviceWindowStart = new Date(
    txTimestamp.getTime() - config.rules.SHARED_DEVICE.windowHours * 60 * 60 * 1000
  );
  const ipWindowStart = new Date(
    txTimestamp.getTime() - config.rules.SHARED_IP.windowHours * 60 * 60 * 1000
  );

  const excludeClause = excludeTransactionId ? { _id: { $ne: excludeTransactionId } } : {};

  const devicePromise = trimmedDevice
    ? Transaction.find({
        ...excludeClause,
        customerId: { $ne: normalizedCustomerId },
        deviceId: new RegExp(`^${escapeRegex(trimmedDevice)}$`, 'i'),
        timestamp: { $gte: deviceWindowStart, $lte: txTimestamp },
      })
        .select('transactionId customerId deviceId ipAddress location amount riskScore riskLevel status timestamp')
        .sort({ timestamp: -1 })
        .limit(500)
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
          .select('transactionId customerId deviceId ipAddress location amount riskScore riskLevel status timestamp')
          .sort({ timestamp: -1 })
          .limit(500)
          .lean()
      : Promise.resolve([]);

  const [sharedDeviceTransactions, sharedIpTransactions] = await Promise.all([
    devicePromise,
    ipPromise,
  ]);

  return { sharedDeviceTransactions, sharedIpTransactions };
};

/**
 * Queries MongoDB for customer history (including dedicated geolocated lookback beyond 200 records)
 * and cross-account shared entities, then evaluates explainable fraud risk using persisted Admin settings.
 */
const analyzeTransactionRisk = async (txData, excludeTransactionId = null, configOverride = null) => {
  const runtimeConfig = configOverride || (await getRuntimeFraudConfig());
  const hasExplicitTimestamp =
    txData.timestamp !== undefined && txData.timestamp !== null && txData.timestamp !== '';
  const txTimestamp = hasExplicitTimestamp ? parseValidTimestamp(txData.timestamp) : new Date();

  if (!txTimestamp) {
    // Explicit invalid timestamp passed: evaluate non-timestamp rules safely with empty prior window
    return evaluateRulesAgainstHistory(txData, [], runtimeConfig, {});
  }

  const normalizedCustomerId = String(txData.customerId || '').trim().toUpperCase();
  const baseQuery = {
    customerId: normalizedCustomerId,
    timestamp: { $lte: txTimestamp },
  };
  if (excludeTransactionId) {
    baseQuery._id = { $ne: excludeTransactionId };
  }

  const geoLookbackStart = new Date(
    txTimestamp.getTime() - runtimeConfig.rules.IMPOSSIBLE_TRAVEL.maxLookbackHours * 60 * 60 * 1000
  );
  const geoQuery = {
    customerId: normalizedCustomerId,
    timestamp: { $gte: geoLookbackStart, $lte: txTimestamp },
    latitude: { $gte: -90, $lte: 90 },
    longitude: { $gte: -180, $lte: 180 },
    ...(excludeTransactionId ? { _id: { $ne: excludeTransactionId } } : {}),
  };

  const [priorHistory, latestGeoTransactions, networkContext] = await Promise.all([
    Transaction.find(baseQuery)
      .select('transactionId amount deviceId location latitude longitude timestamp')
      .sort({ timestamp: -1 })
      .limit(500)
      .lean(),
    // Dedicated indexed geo-lookup ensures >200 non-geolocated transactions never hide a valid recent geolocated transaction
    hasValidCoordinates(txData)
      ? Transaction.find(geoQuery)
          .select('transactionId amount deviceId location latitude longitude timestamp')
          .sort({ timestamp: -1 })
          .limit(10)
          .lean()
      : Promise.resolve([]),
    fetchSharedEntityTransactions(txData, excludeTransactionId, runtimeConfig),
  ]);

  // Merge priorHistory and latestGeoTransactions without duplicates
  const seenIds = new Set(priorHistory.map((tx) => String(tx._id)));
  const mergedPrior = [...priorHistory];
  for (const geoTx of latestGeoTransactions) {
    if (!seenIds.has(String(geoTx._id))) {
      mergedPrior.push(geoTx);
      seenIds.add(String(geoTx._id));
    }
  }

  return evaluateRulesAgainstHistory(txData, mergedPrior, runtimeConfig, networkContext);
};

/**
 * Builds structured Device & IP sharing timeline data for Transaction Details and Investigation pages.
 * Never exposes passwords, tokens, or unrelated personal data.
 */
const buildSharingTimeline = async (transaction, runtimeConfig = null) => {
  const config = runtimeConfig || (await getRuntimeFraudConfig());
  const txTimestamp = parseValidTimestamp(transaction.timestamp) || new Date();
  const trimmedDevice = String(transaction.deviceId || '').trim();
  const trimmedIp = String(transaction.ipAddress || '').trim();

  const deviceWindowStart = new Date(
    txTimestamp.getTime() - config.rules.SHARED_DEVICE.windowHours * 60 * 60 * 1000
  );
  const ipWindowStart = new Date(
    txTimestamp.getTime() - config.rules.SHARED_IP.windowHours * 60 * 60 * 1000
  );

  const [deviceTxs, ipTxs] = await Promise.all([
    trimmedDevice
      ? Transaction.find({
          deviceId: new RegExp(`^${escapeRegex(trimmedDevice)}$`, 'i'),
          timestamp: { $gte: deviceWindowStart, $lte: txTimestamp },
        })
          .select('transactionId customerId deviceId ipAddress location amount riskScore riskLevel status timestamp')
          .sort({ timestamp: 1 })
          .limit(100)
          .lean()
      : Promise.resolve([]),
    trimmedIp && trimmedIp !== '0.0.0.0' && trimmedIp !== '::'
      ? Transaction.find({
          ipAddress: trimmedIp,
          timestamp: { $gte: ipWindowStart, $lte: txTimestamp },
        })
          .select('transactionId customerId deviceId ipAddress location amount riskScore riskLevel status timestamp')
          .sort({ timestamp: 1 })
          .limit(100)
          .lean()
      : Promise.resolve([]),
  ]);

  const currentCustomerId = String(transaction.customerId || '').trim().toUpperCase();
  const deviceAccounts = [...new Set(deviceTxs.map((t) => String(t.customerId).toUpperCase()))];
  const otherDeviceAccounts = deviceAccounts.filter((c) => c !== currentCustomerId);

  const ipAccounts = [...new Set(ipTxs.map((t) => String(t.customerId).toUpperCase()))];
  const otherIpAccounts = ipAccounts.filter((c) => c !== currentCustomerId);

  return {
    deviceId: trimmedDevice || null,
    deviceWindowHours: config.rules.SHARED_DEVICE.windowHours,
    distinctAccountCount: deviceAccounts.length,
    relatedCustomerAccounts: otherDeviceAccounts,
    firstObserved: deviceTxs[0]?.timestamp || transaction.timestamp,
    lastObserved: deviceTxs[deviceTxs.length - 1]?.timestamp || transaction.timestamp,
    deviceEvents: deviceTxs.map((t) => ({
      _id: t._id,
      transactionId: t.transactionId,
      customerId: t.customerId,
      deviceId: t.deviceId,
      ipAddress: t.ipAddress || '',
      location: t.location,
      amount: t.amount,
      riskScore: t.riskScore,
      riskLevel: t.riskLevel,
      status: t.status,
      timestamp: t.timestamp,
      isCurrentTransaction: String(t._id) === String(transaction._id),
      isOtherCustomer: String(t.customerId).toUpperCase() !== currentCustomerId,
    })),
    sharedIp: {
      ipAddress: trimmedIp || null,
      ipWindowHours: config.rules.SHARED_IP.windowHours,
      distinctAccountCount: ipAccounts.length,
      relatedCustomerAccounts: otherIpAccounts,
      firstObserved: ipTxs[0]?.timestamp || (trimmedIp ? transaction.timestamp : null),
      lastObserved: ipTxs[ipTxs.length - 1]?.timestamp || (trimmedIp ? transaction.timestamp : null),
      ipEvents: ipTxs.map((t) => ({
        _id: t._id,
        transactionId: t.transactionId,
        customerId: t.customerId,
        deviceId: t.deviceId,
        location: t.location,
        riskScore: t.riskScore,
        riskLevel: t.riskLevel,
        timestamp: t.timestamp,
        isCurrentTransaction: String(t._id) === String(transaction._id),
        isOtherCustomer: String(t.customerId).toUpperCase() !== currentCustomerId,
      })),
    },
  };
};

/**
 * Builds an interactive graph payload (nodes & edges) connecting Customers, Transactions, Devices, and IPs
 * from existing transaction & sharing timeline data without exposing sensitive personal fields.
 */
const buildFraudNetworkGraph = (transaction, customerHistory = [], sharingTimeline = null) => {
  const nodesMap = new Map();
  const edgesMap = new Map();

  const upsertNode = (node) => {
    const existing = nodesMap.get(node.id);
    if (!existing) {
      nodesMap.set(node.id, node);
    } else {
      nodesMap.set(node.id, {
        ...existing,
        ...node,
        suspicious: Boolean(existing.suspicious || node.suspicious),
        relatedTransactions: [
          ...new Set([...(existing.relatedTransactions || []), ...(node.relatedTransactions || [])]),
        ],
        relatedAccounts: [
          ...new Set([...(existing.relatedAccounts || []), ...(node.relatedAccounts || [])]),
        ],
      });
    }
  };

  const addEdge = (source, target, relationship, suspicious = false) => {
    const key = `${source}->${target}:${relationship}`;
    if (!edgesMap.has(key)) {
      edgesMap.set(key, { id: key, source, target, relationship, suspicious });
    } else if (suspicious) {
      edgesMap.get(key).suspicious = true;
    }
  };

  const focalCustId = String(transaction.customerId).toUpperCase();
  const hasSharedDevice = (sharingTimeline?.relatedCustomerAccounts?.length || 0) > 0;
  const hasSharedIp = (sharingTimeline?.sharedIp?.relatedCustomerAccounts?.length || 0) > 0;

  const combinedTxs = [];
  const seenTx = new Set();
  const pushTx = (t) => {
    const id = String(t._id || t.transactionId);
    if (!seenTx.has(id)) {
      seenTx.add(id);
      combinedTxs.push(t);
    }
  };

  pushTx(transaction);
  (customerHistory || []).slice(0, 12).forEach(pushTx);
  (sharingTimeline?.deviceEvents || []).slice(0, 15).forEach(pushTx);
  (sharingTimeline?.sharedIp?.ipEvents || []).slice(0, 15).forEach(pushTx);

  for (const t of combinedTxs) {
    const cust = String(t.customerId).toUpperCase();
    const txCode = t.transactionId;
    const dev = String(t.deviceId || '').trim();
    const ip = String(t.ipAddress || '').trim();
    const isSuspiciousTx = ['High', 'Medium'].includes(t.riskLevel) || t.status === 'Confirmed Fraud';
    const isFocalTx = String(t._id || '') === String(transaction._id || '') || txCode === transaction.transactionId;

    const custNodeId = `CUST:${cust}`;
    const txNodeId = `TXN:${txCode}`;

    upsertNode({
      id: custNodeId,
      type: 'customer',
      label: cust,
      suspicious: cust === focalCustId ? isSuspiciousTx || hasSharedDevice : hasSharedDevice || isSuspiciousTx,
      meta: {
        customerId: cust,
        isFocalCustomer: cust === focalCustId,
      },
      relatedTransactions: [txCode],
      relatedAccounts: [cust],
    });

    upsertNode({
      id: txNodeId,
      type: 'transaction',
      label: txCode,
      suspicious: isSuspiciousTx,
      isFocal: isFocalTx,
      meta: {
        _id: t._id || null,
        transactionId: txCode,
        customerId: cust,
        amount: t.amount,
        location: t.location,
        riskScore: t.riskScore,
        riskLevel: t.riskLevel,
        status: t.status,
        timestamp: t.timestamp,
      },
      relatedTransactions: [txCode],
      relatedAccounts: [cust],
    });

    addEdge(custNodeId, txNodeId, 'initiated', isSuspiciousTx);

    if (dev) {
      const devNodeId = `DEV:${dev.toLowerCase()}`;
      const devSuspicious =
        hasSharedDevice && dev.toLowerCase() === String(transaction.deviceId || '').toLowerCase();
      upsertNode({
        id: devNodeId,
        type: 'device',
        label: dev,
        suspicious: devSuspicious,
        meta: {
          deviceId: dev,
          sharedAcrossAccounts: devSuspicious,
        },
        relatedTransactions: [txCode],
        relatedAccounts: [cust],
      });
      addEdge(txNodeId, devNodeId, 'used_device', devSuspicious);
    }

    if (ip && ip !== '0.0.0.0' && ip !== '::') {
      const ipNodeId = `IP:${ip}`;
      const ipSuspicious = hasSharedIp && ip === String(transaction.ipAddress || '').trim();
      upsertNode({
        id: ipNodeId,
        type: 'ip',
        label: ip,
        suspicious: ipSuspicious,
        meta: {
          ipAddress: ip,
          sharedAcrossAccounts: ipSuspicious,
        },
        relatedTransactions: [txCode],
        relatedAccounts: [cust],
      });
      addEdge(txNodeId, ipNodeId, 'from_ip', ipSuspicious);
    }
  }

  return {
    nodes: Array.from(nodesMap.values()),
    edges: Array.from(edgesMap.values()),
    summary: {
      totalNodes: nodesMap.size,
      totalEdges: edgesMap.size,
      hasSharedDevice,
      hasSharedIp,
    },
  };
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

      // Notify authorized active admins/analysts without failing transaction creation
      if (!alert.emailNotificationSent) {
        try {
          const authorizedUsers = await User.find({
            isActive: true,
            role: { $in: ['admin', 'analyst'] },
          })
            .select('email')
            .lean();
          const recipients = authorizedUsers.map((u) => u.email).filter(Boolean);
          const mailResult = await sendHighRiskAlertEmail({
            recipients,
            alert,
            transaction,
          });

          if (mailResult.delivered) {
            alert.emailNotificationSent = true;
            alert.emailNotificationSentAt = new Date();
            alert.emailNotificationStatus = 'sent';
          } else if (mailResult.skipped) {
            alert.emailNotificationStatus = 'skipped';
          } else {
            alert.emailNotificationStatus = 'failed';
          }
          await alert.save();
        } catch {
          alert.emailNotificationStatus = 'failed';
          await alert.save().catch(() => {});
        }
      }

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
  parseValidTimestamp,
  hasValidCoordinates,
  calculateHaversineDistanceKm,
  getRuntimeFraudConfig,
  classifyRiskLevel,
  getInitialStatusForRisk,
  evaluateGeoVelocityRule,
  evaluateSharedEntityRules,
  evaluateRulesAgainstHistory,
  fetchSharedEntityTransactions,
  analyzeTransactionRisk,
  buildSharingTimeline,
  buildFraudNetworkGraph,
  buildAlertReasons,
  syncAlertForTransaction,
  ensureAlertForHighRiskTransaction,
};
