/**
 * Configurable parameters for the explainable rule-based fraud detection engine.
 * Note: FraudShield uses deterministic, transparent scoring rules — not a trained ML model.
 */
const toNumber = (val, fallback) => {
  if (val === undefined || val === null || val === '') return fallback;
  const parsed = Number(val);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const fraudConfig = {
  rules: {
    HIGH_AMOUNT: {
      code: 'HIGH_AMOUNT',
      name: 'Unusually High Transaction Amount',
      points: 30,
      multiplier: toNumber(process.env.FRAUD_HIGH_AMOUNT_MULTIPLIER, 3),
      minThresholdWithHistory: toNumber(process.env.FRAUD_MIN_HIGH_AMOUNT, 2500),
      // Missing history is never treated as proof of fraud; only extreme standalone amounts trigger.
      extremeThresholdNoHistory: toNumber(process.env.FRAUD_EXTREME_AMOUNT_NO_HISTORY, 10000),
    },
    RAPID_TRANSACTIONS: {
      code: 'RAPID_TRANSACTIONS',
      name: 'Multiple Rapid Transactions',
      points: 25,
      windowMinutes: toNumber(process.env.FRAUD_RAPID_TX_WINDOW_MINUTES, 10),
      minPriorCountInWindow: toNumber(process.env.FRAUD_RAPID_TX_COUNT, 3),
    },
    NEW_DEVICE: {
      code: 'NEW_DEVICE',
      name: 'New Device Detected',
      points: 15,
    },
    NEW_LOCATION: {
      code: 'NEW_LOCATION',
      name: 'New Location Detected',
      points: 20,
    },
    UNUSUAL_TIME: {
      code: 'UNUSUAL_TIME',
      name: 'Unusual Transaction Time',
      points: 10,
      // Hours in UTC [startHour, endHour) e.g. 00:00 - 04:59
      startHour: toNumber(process.env.FRAUD_UNUSUAL_START_HOUR, 0),
      endHour: toNumber(process.env.FRAUD_UNUSUAL_END_HOUR, 5),
    },
    IMPOSSIBLE_TRAVEL: {
      code: 'IMPOSSIBLE_TRAVEL',
      name: 'Impossible Travel / Geo-Velocity Anomaly',
      points: toNumber(process.env.FRAUD_IMPOSSIBLE_TRAVEL_POINTS, 35),
      maxSpeedKmh: toNumber(process.env.FRAUD_MAX_TRAVEL_SPEED_KMH, 900),
      minDistanceKm: toNumber(process.env.FRAUD_MIN_TRAVEL_DISTANCE_KM, 100),
      maxLookbackHours: toNumber(process.env.FRAUD_GEO_LOOKBACK_HOURS, 72),
    },
    SHARED_DEVICE: {
      code: 'SHARED_DEVICE',
      name: 'Shared Device Across Multiple Accounts',
      points: toNumber(process.env.FRAUD_SHARED_DEVICE_POINTS, 25),
      windowHours: toNumber(process.env.FRAUD_SHARED_ENTITY_WINDOW_HOURS, 168),
      minOtherCustomers: toNumber(process.env.FRAUD_SHARED_DEVICE_MIN_OTHERS, 1),
    },
    SHARED_IP: {
      code: 'SHARED_IP',
      name: 'Shared IP Address Indicator',
      // Kept low so shared public/NAT IPs alone never trigger Medium/High risk or fraud labels
      points: toNumber(process.env.FRAUD_SHARED_IP_POINTS, 10),
      escalatedPoints: toNumber(process.env.FRAUD_SHARED_IP_ESCALATED_POINTS, 20),
      windowHours: toNumber(process.env.FRAUD_SHARED_ENTITY_WINDOW_HOURS, 168),
      minOtherCustomers: toNumber(process.env.FRAUD_SHARED_IP_MIN_OTHERS, 1),
      burstWindowMinutes: toNumber(process.env.FRAUD_SHARED_IP_BURST_MINUTES, 60),
      burstOtherCustomersThreshold: toNumber(process.env.FRAUD_SHARED_IP_BURST_OTHERS, 2),
    },
  },
  thresholds: {
    lowMax: 29,
    mediumMax: 59,
    highMin: 60,
    maxScore: 100,
  },
};

module.exports = fraudConfig;
