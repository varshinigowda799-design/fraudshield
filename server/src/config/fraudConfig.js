/**
 * Configurable parameters for the explainable rule-based fraud detection engine.
 * Note: FraudShield uses deterministic, transparent scoring rules — not a trained ML model.
 */
const toNumber = (val, fallback) => {
  if (val === undefined || val === null || val === '') return fallback;
  const parsed = Number(val);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const toBoundedNumber = (val, fallback, min, max) => {
  const num = toNumber(val, fallback);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
};

const toBool = (val, fallback = true) =>
  typeof val === 'boolean' ? val : fallback;

const getDefaultSettingsPayload = () => ({
  highAmount: {
    enabled: true,
    points: toBoundedNumber(process.env.FRAUD_HIGH_AMOUNT_POINTS, 30, 0, 100),
    multiplier: toBoundedNumber(process.env.FRAUD_HIGH_AMOUNT_MULTIPLIER, 3, 1, 50),
    minThresholdWithHistory: toBoundedNumber(process.env.FRAUD_MIN_HIGH_AMOUNT, 2500, 1, 10000000),
    extremeThresholdNoHistory: toBoundedNumber(
      process.env.FRAUD_EXTREME_AMOUNT_NO_HISTORY,
      10000,
      1,
      10000000
    ),
  },
  rapidTransactions: {
    enabled: true,
    points: toBoundedNumber(process.env.FRAUD_RAPID_TX_POINTS, 25, 0, 100),
    windowMinutes: toBoundedNumber(process.env.FRAUD_RAPID_TX_WINDOW_MINUTES, 10, 1, 1440),
    minPriorCountInWindow: toBoundedNumber(process.env.FRAUD_RAPID_TX_COUNT, 3, 1, 100),
  },
  newDevice: {
    enabled: true,
    points: toBoundedNumber(process.env.FRAUD_NEW_DEVICE_POINTS, 15, 0, 100),
  },
  newLocation: {
    enabled: true,
    points: toBoundedNumber(process.env.FRAUD_NEW_LOCATION_POINTS, 20, 0, 100),
  },
  unusualTime: {
    enabled: true,
    points: toBoundedNumber(process.env.FRAUD_UNUSUAL_TIME_POINTS, 10, 0, 100),
    startHour: toBoundedNumber(process.env.FRAUD_UNUSUAL_START_HOUR, 0, 0, 23),
    endHour: toBoundedNumber(process.env.FRAUD_UNUSUAL_END_HOUR, 5, 0, 24),
  },
  impossibleTravel: {
    enabled: true,
    points: toBoundedNumber(process.env.FRAUD_IMPOSSIBLE_TRAVEL_POINTS, 35, 0, 100),
    maxSpeedKmh: toBoundedNumber(process.env.FRAUD_MAX_TRAVEL_SPEED_KMH, 900, 50, 10000),
    minDistanceKm: toBoundedNumber(process.env.FRAUD_MIN_TRAVEL_DISTANCE_KM, 100, 1, 20000),
    lookbackHours: toBoundedNumber(process.env.FRAUD_GEO_LOOKBACK_HOURS, 72, 1, 720),
  },
  sharedDevice: {
    enabled: true,
    points: toBoundedNumber(process.env.FRAUD_SHARED_DEVICE_POINTS, 25, 0, 100),
    lookbackHours: toBoundedNumber(process.env.FRAUD_SHARED_ENTITY_WINDOW_HOURS, 168, 1, 2160),
    minDistinctAccounts: toBoundedNumber(
      process.env.FRAUD_SHARED_DEVICE_MIN_ACCOUNTS,
      toNumber(process.env.FRAUD_SHARED_DEVICE_MIN_OTHERS, 1) + 1,
      2,
      50
    ),
  },
  sharedIp: {
    enabled: true,
    // Capped below Medium threshold (30) so shared public IPs alone never prove fraud
    points: toBoundedNumber(process.env.FRAUD_SHARED_IP_POINTS, 10, 0, 29),
    rapidBurstPoints: toBoundedNumber(process.env.FRAUD_SHARED_IP_ESCALATED_POINTS, 20, 0, 29),
    lookbackHours: toBoundedNumber(process.env.FRAUD_SHARED_ENTITY_WINDOW_HOURS, 168, 1, 2160),
    minDistinctAccounts: toBoundedNumber(
      process.env.FRAUD_SHARED_IP_MIN_ACCOUNTS,
      toNumber(process.env.FRAUD_SHARED_IP_MIN_OTHERS, 1) + 1,
      2,
      100
    ),
    burstWindowMinutes: toBoundedNumber(process.env.FRAUD_SHARED_IP_BURST_MINUTES, 60, 1, 1440),
    burstMinDistinctAccounts: toBoundedNumber(
      process.env.FRAUD_SHARED_IP_BURST_ACCOUNTS,
      toNumber(process.env.FRAUD_SHARED_IP_BURST_OTHERS, 2) + 1,
      2,
      100
    ),
  },
});

/**
 * Builds a sanitized runtime fraud config object from a persisted FraudRuleSettings document
 * (or defaults if none exists / fields are corrupted). Ensures invalid values never crash scoring.
 */
const buildRuntimeConfig = (settingsDoc = null) => {
  const defaults = getDefaultSettingsPayload();
  const s = settingsDoc && typeof settingsDoc === 'object' ? settingsDoc : {};

  const high = s.highAmount || {};
  const rapid = s.rapidTransactions || {};
  const dev = s.newDevice || {};
  const loc = s.newLocation || {};
  const time = s.unusualTime || {};
  const geo = s.impossibleTravel || {};
  const sharedDev = s.sharedDevice || {};
  const sharedIp = s.sharedIp || {};

  const sharedDeviceMinDistinct = toBoundedNumber(
    sharedDev.minDistinctAccounts,
    defaults.sharedDevice.minDistinctAccounts,
    2,
    50
  );
  const sharedIpMinDistinct = toBoundedNumber(
    sharedIp.minDistinctAccounts,
    defaults.sharedIp.minDistinctAccounts,
    2,
    100
  );
  const burstMinDistinct = toBoundedNumber(
    sharedIp.burstMinDistinctAccounts,
    defaults.sharedIp.burstMinDistinctAccounts,
    2,
    100
  );

  return {
    rules: {
      HIGH_AMOUNT: {
        code: 'HIGH_AMOUNT',
        name: 'Unusually High Transaction Amount',
        enabled: toBool(high.enabled, defaults.highAmount.enabled),
        points: toBoundedNumber(high.points, defaults.highAmount.points, 0, 100),
        multiplier: toBoundedNumber(high.multiplier, defaults.highAmount.multiplier, 1, 50),
        minThresholdWithHistory: toBoundedNumber(
          high.minThresholdWithHistory,
          defaults.highAmount.minThresholdWithHistory,
          1,
          10000000
        ),
        extremeThresholdNoHistory: toBoundedNumber(
          high.extremeThresholdNoHistory,
          defaults.highAmount.extremeThresholdNoHistory,
          1,
          10000000
        ),
      },
      RAPID_TRANSACTIONS: {
        code: 'RAPID_TRANSACTIONS',
        name: 'Multiple Rapid Transactions',
        enabled: toBool(rapid.enabled, defaults.rapidTransactions.enabled),
        points: toBoundedNumber(rapid.points, defaults.rapidTransactions.points, 0, 100),
        windowMinutes: toBoundedNumber(
          rapid.windowMinutes,
          defaults.rapidTransactions.windowMinutes,
          1,
          1440
        ),
        minPriorCountInWindow: toBoundedNumber(
          rapid.minPriorCountInWindow,
          defaults.rapidTransactions.minPriorCountInWindow,
          1,
          100
        ),
      },
      NEW_DEVICE: {
        code: 'NEW_DEVICE',
        name: 'New Device Detected',
        enabled: toBool(dev.enabled, defaults.newDevice.enabled),
        points: toBoundedNumber(dev.points, defaults.newDevice.points, 0, 100),
      },
      NEW_LOCATION: {
        code: 'NEW_LOCATION',
        name: 'New Location Detected',
        enabled: toBool(loc.enabled, defaults.newLocation.enabled),
        points: toBoundedNumber(loc.points, defaults.newLocation.points, 0, 100),
      },
      UNUSUAL_TIME: {
        code: 'UNUSUAL_TIME',
        name: 'Unusual Transaction Time',
        enabled: toBool(time.enabled, defaults.unusualTime.enabled),
        points: toBoundedNumber(time.points, defaults.unusualTime.points, 0, 100),
        startHour: toBoundedNumber(time.startHour, defaults.unusualTime.startHour, 0, 23),
        endHour: toBoundedNumber(time.endHour, defaults.unusualTime.endHour, 0, 24),
      },
      IMPOSSIBLE_TRAVEL: {
        code: 'IMPOSSIBLE_TRAVEL',
        name: 'Impossible Travel / Geo-Velocity Anomaly',
        enabled: toBool(geo.enabled, defaults.impossibleTravel.enabled),
        points: toBoundedNumber(geo.points, defaults.impossibleTravel.points, 0, 100),
        maxSpeedKmh: toBoundedNumber(geo.maxSpeedKmh, defaults.impossibleTravel.maxSpeedKmh, 50, 10000),
        minDistanceKm: toBoundedNumber(
          geo.minDistanceKm,
          defaults.impossibleTravel.minDistanceKm,
          1,
          20000
        ),
        maxLookbackHours: toBoundedNumber(
          geo.lookbackHours,
          defaults.impossibleTravel.lookbackHours,
          1,
          720
        ),
      },
      SHARED_DEVICE: {
        code: 'SHARED_DEVICE',
        name: 'Shared Device Across Multiple Accounts',
        enabled: toBool(sharedDev.enabled, defaults.sharedDevice.enabled),
        points: toBoundedNumber(sharedDev.points, defaults.sharedDevice.points, 0, 100),
        windowHours: toBoundedNumber(
          sharedDev.lookbackHours,
          defaults.sharedDevice.lookbackHours,
          1,
          2160
        ),
        minDistinctAccounts: sharedDeviceMinDistinct,
        minOtherCustomers: Math.max(1, sharedDeviceMinDistinct - 1),
      },
      SHARED_IP: {
        code: 'SHARED_IP',
        name: 'Shared IP Address Indicator',
        enabled: toBool(sharedIp.enabled, defaults.sharedIp.enabled),
        points: toBoundedNumber(sharedIp.points, defaults.sharedIp.points, 0, 29),
        escalatedPoints: toBoundedNumber(
          sharedIp.rapidBurstPoints,
          defaults.sharedIp.rapidBurstPoints,
          0,
          29
        ),
        windowHours: toBoundedNumber(
          sharedIp.lookbackHours,
          defaults.sharedIp.lookbackHours,
          1,
          2160
        ),
        minDistinctAccounts: sharedIpMinDistinct,
        minOtherCustomers: Math.max(1, sharedIpMinDistinct - 1),
        burstWindowMinutes: toBoundedNumber(
          sharedIp.burstWindowMinutes,
          defaults.sharedIp.burstWindowMinutes,
          1,
          1440
        ),
        burstMinDistinctAccounts: burstMinDistinct,
        burstOtherCustomersThreshold: Math.max(1, burstMinDistinct - 1),
      },
    },
    thresholds: {
      lowMax: 29,
      mediumMax: 59,
      highMin: 60,
      maxScore: 100,
    },
  };
};

const defaultRuntimeConfig = buildRuntimeConfig();

module.exports = {
  ...defaultRuntimeConfig,
  getDefaultSettingsPayload,
  buildRuntimeConfig,
};
