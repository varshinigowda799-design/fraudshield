const mongoose = require('mongoose');

const fraudRuleSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'default',
      unique: true,
      immutable: true,
    },
    highAmount: {
      enabled: { type: Boolean, default: true },
      points: { type: Number, default: 30, min: 0, max: 100 },
      multiplier: { type: Number, default: 3, min: 1, max: 50 },
      minThresholdWithHistory: { type: Number, default: 2500, min: 1 },
      extremeThresholdNoHistory: { type: Number, default: 10000, min: 1 },
    },
    rapidTransactions: {
      enabled: { type: Boolean, default: true },
      points: { type: Number, default: 25, min: 0, max: 100 },
      windowMinutes: { type: Number, default: 10, min: 1, max: 1440 },
      minPriorCountInWindow: { type: Number, default: 3, min: 1, max: 100 },
    },
    newDevice: {
      enabled: { type: Boolean, default: true },
      points: { type: Number, default: 15, min: 0, max: 100 },
    },
    newLocation: {
      enabled: { type: Boolean, default: true },
      points: { type: Number, default: 20, min: 0, max: 100 },
    },
    unusualTime: {
      enabled: { type: Boolean, default: true },
      points: { type: Number, default: 10, min: 0, max: 100 },
      startHour: { type: Number, default: 0, min: 0, max: 23 },
      endHour: { type: Number, default: 5, min: 0, max: 24 },
    },
    impossibleTravel: {
      enabled: { type: Boolean, default: true },
      points: { type: Number, default: 35, min: 0, max: 100 },
      maxSpeedKmh: { type: Number, default: 900, min: 50, max: 10000 },
      minDistanceKm: { type: Number, default: 100, min: 1, max: 20000 },
      lookbackHours: { type: Number, default: 72, min: 1, max: 720 },
    },
    sharedDevice: {
      enabled: { type: Boolean, default: true },
      points: { type: Number, default: 25, min: 0, max: 100 },
      lookbackHours: { type: Number, default: 168, min: 1, max: 2160 },
      minDistinctAccounts: { type: Number, default: 2, min: 2, max: 50 },
    },
    sharedIp: {
      enabled: { type: Boolean, default: true },
      // Contextual low weight so public/NAT shared IPs alone never prove fraud
      points: { type: Number, default: 10, min: 0, max: 29 },
      rapidBurstPoints: { type: Number, default: 20, min: 0, max: 29 },
      lookbackHours: { type: Number, default: 168, min: 1, max: 2160 },
      minDistinctAccounts: { type: Number, default: 2, min: 2, max: 100 },
      burstWindowMinutes: { type: Number, default: 60, min: 1, max: 1440 },
      burstMinDistinctAccounts: { type: Number, default: 3, min: 2, max: 100 },
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('FraudRuleSettings', fraudRuleSettingsSchema);
