const mongoose = require('mongoose');

const investigationLogSchema = new mongoose.Schema(
  {
    transaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Transaction',
      required: true,
      index: true,
    },
    alert: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Alert',
      default: null,
      index: true,
    },
    investigator: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    actionType: {
      type: String,
      enum: ['Note', 'Status Change', 'Decision', 'Assignment', 'System'],
      required: true,
    },
    decision: {
      type: String,
      enum: ['Pending', 'Confirmed Fraud', 'False Positive', 'Escalated', 'Cleared'],
      default: 'Pending',
    },
    notes: {
      type: String,
      required: [true, 'Investigation note is required'],
      trim: true,
      maxlength: 2000,
    },
    previousStatus: {
      type: String,
      default: '',
    },
    newStatus: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

investigationLogSchema.index({ transaction: 1, createdAt: -1 });

module.exports = mongoose.model('InvestigationLog', investigationLogSchema);
