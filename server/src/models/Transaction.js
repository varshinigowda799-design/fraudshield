const mongoose = require('mongoose');

const triggeredRuleSchema = new mongoose.Schema(
  {
    ruleCode: { type: String, required: true },
    ruleName: { type: String, required: true },
    points: { type: Number, required: true },
    description: { type: String, required: true },
    details: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { _id: false }
);

const transactionSchema = new mongoose.Schema(
  {
    transactionId: {
      type: String,
      required: [true, 'Transaction ID is required'],
      unique: true,
      trim: true,
      uppercase: true,
    },
    customerId: {
      type: String,
      required: [true, 'Customer ID is required'],
      trim: true,
      uppercase: true,
      index: true,
    },
    amount: {
      type: Number,
      required: [true, 'Transaction amount is required'],
      min: [0.01, 'Amount must be greater than zero'],
    },
    transactionType: {
      type: String,
      required: [true, 'Transaction type is required'],
      enum: ['Transfer', 'Payment', 'Withdrawal', 'Purchase', 'Deposit'],
    },
    location: {
      type: String,
      required: [true, 'Location is required'],
      trim: true,
    },
    latitude: {
      type: Number,
      min: [-90, 'Latitude must be between -90 and 90'],
      max: [90, 'Latitude must be between -90 and 90'],
      default: null,
    },
    longitude: {
      type: Number,
      min: [-180, 'Longitude must be between -180 and 180'],
      max: [180, 'Longitude must be between -180 and 180'],
      default: null,
    },
    deviceId: {
      type: String,
      required: [true, 'Device ID is required'],
      trim: true,
    },
    ipAddress: {
      type: String,
      trim: true,
      default: '',
    },
    timestamp: {
      type: Date,
      default: Date.now,
      index: true,
    },
    riskScore: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },
    riskLevel: {
      type: String,
      enum: ['Low', 'Medium', 'High'],
      default: 'Low',
      index: true,
    },
    status: {
      type: String,
      enum: ['Approved', 'Under Review', 'Flagged', 'Confirmed Fraud', 'Cleared', 'Blocked'],
      default: 'Approved',
      index: true,
    },
    triggeredRules: {
      type: [triggeredRuleSchema],
      default: [],
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

transactionSchema.index({ customerId: 1, timestamp: -1 });
transactionSchema.index({ customerId: 1, timestamp: -1, latitude: 1, longitude: 1 });
transactionSchema.index({ riskLevel: 1, status: 1 });
transactionSchema.index({ timestamp: -1 });
transactionSchema.index({ deviceId: 1, timestamp: -1 });
transactionSchema.index({ ipAddress: 1, timestamp: -1 });
transactionSchema.index({ 'triggeredRules.ruleCode': 1, timestamp: -1 });

module.exports = mongoose.model('Transaction', transactionSchema);
