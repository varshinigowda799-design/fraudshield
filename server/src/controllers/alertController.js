const Alert = require('../models/Alert');
const Transaction = require('../models/Transaction');
const User = require('../models/User');
const InvestigationLog = require('../models/InvestigationLog');
const { escapeRegex } = require('../utils/sanitize');

/**
 * @desc    Get alerts with filters, search, and pagination
 * @route   GET /api/alerts
 * @access  Private (Admin, Analyst)
 */
const getAlerts = async (req, res, next) => {
  try {
    const {
      severity,
      status,
      search = '',
      assignedTo,
      page = 1,
      limit = 10,
    } = req.query;

    const query = {};

    if (severity && ['Low', 'Medium', 'High'].includes(severity)) {
      query.severity = severity;
    }

    if (
      status &&
      ['Open', 'Investigating', 'Confirmed Fraud', 'False Positive', 'Resolved'].includes(status)
    ) {
      query.status = status;
    }

    if (assignedTo === 'unassigned') {
      query.assignedTo = null;
    } else if (assignedTo) {
      query.assignedTo = assignedTo;
    }

    if (search.trim()) {
      const safeSearch = new RegExp(escapeRegex(search.trim()), 'i');
      const matchingTransactions = await Transaction.find({
        $or: [{ transactionId: safeSearch }, { location: safeSearch }],
      })
        .select('_id')
        .lean();

      const matchingTxIds = matchingTransactions.map((t) => t._id);

      query.$or = [
        { alertId: safeSearch },
        { customerId: safeSearch },
        { reasons: safeSearch },
        ...(matchingTxIds.length > 0 ? [{ transaction: { $in: matchingTxIds } }] : []),
      ];
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
    const skip = (pageNum - 1) * limitNum;

    const [alerts, total] = await Promise.all([
      Alert.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate('transaction')
        .populate('assignedTo', 'name email role')
        .lean(),
      Alert.countDocuments(query),
    ]);

    return res.status(200).json({
      success: true,
      data: alerts,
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
 * @desc    Get unread count and recent alerts for in-app notifications
 * @route   GET /api/alerts/notifications
 * @access  Private (Admin, Analyst)
 */
const getNotifications = async (req, res, next) => {
  try {
    const [unreadCount, recentAlerts] = await Promise.all([
      Alert.countDocuments({ isRead: false }),
      Alert.find()
        .sort({ createdAt: -1 })
        .limit(10)
        .populate('transaction', 'transactionId amount transactionType location timestamp')
        .lean(),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        unreadCount,
        recentAlerts,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Mark a single alert notification as read
 * @route   PATCH /api/alerts/:id/read
 * @access  Private (Admin, Analyst)
 */
const markAlertAsRead = async (req, res, next) => {
  try {
    const alert = await Alert.findByIdAndUpdate(
      req.params.id,
      { isRead: true, readAt: new Date() },
      { new: true }
    ).populate('transaction');

    if (!alert) {
      return res.status(404).json({
        success: false,
        message: 'Alert not found.',
      });
    }

    return res.status(200).json({
      success: true,
      data: alert,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Mark all unread alert notifications as read
 * @route   PATCH /api/alerts/notifications/read-all
 * @access  Private (Admin, Analyst)
 */
const markAllAlertsAsRead = async (req, res, next) => {
  try {
    await Alert.updateMany(
      { isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );

    return res.status(200).json({
      success: true,
      message: 'All notifications marked as read.',
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Assign alert to an analyst (Admin can assign anyone; Analyst can self-assign)
 * @route   PATCH /api/alerts/:id/assign
 * @access  Private (Admin, Analyst)
 */
const assignAlert = async (req, res, next) => {
  try {
    const { assignedTo } = req.body;
    const alert = await Alert.findById(req.params.id);
    if (!alert) {
      return res.status(404).json({
        success: false,
        message: 'Alert not found.',
      });
    }

    // RBAC check: analysts may only self-assign or unassign themselves; admins can assign to anyone
    if (
      req.user.role !== 'admin' &&
      assignedTo &&
      String(assignedTo) !== String(req.user._id)
    ) {
      return res.status(403).json({
        success: false,
        message: 'Only administrators can assign alerts to other analysts.',
      });
    }

    let assignee = null;
    if (assignedTo) {
      assignee = await User.findById(assignedTo).select('name email role isActive');
      if (!assignee || !assignee.isActive) {
        return res.status(404).json({
          success: false,
          message: 'Target analyst not found or inactive.',
        });
      }
    }

    const previousStatus = alert.status;
    alert.assignedTo = assignee ? assignee._id : null;
    if (assignee && alert.status === 'Open') {
      alert.status = 'Investigating';
    }
    await alert.save();

    await InvestigationLog.create({
      transaction: alert.transaction,
      alert: alert._id,
      investigator: req.user._id,
      actionType: 'Assignment',
      decision: 'Pending',
      notes: assignee
        ? `Alert ${alert.alertId} assigned to ${assignee.name} (${assignee.role}).`
        : `Alert ${alert.alertId} unassigned.`,
      previousStatus,
      newStatus: alert.status,
    });

    const populated = await Alert.findById(alert._id)
      .populate('transaction')
      .populate('assignedTo', 'name email role');

    return res.status(200).json({
      success: true,
      message: 'Alert assignment updated.',
      data: populated,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Update alert status and synchronize linked transaction status
 * @route   PATCH /api/alerts/:id/status
 * @access  Private (Admin, Analyst)
 */
const updateAlertStatus = async (req, res, next) => {
  try {
    const { status, notes } = req.body;
    const alert = await Alert.findById(req.params.id);

    if (!alert) {
      return res.status(404).json({
        success: false,
        message: 'Alert not found.',
      });
    }

    const previousStatus = alert.status;
    alert.status = status;
    alert.isRead = true;
    if (!alert.readAt) alert.readAt = new Date();

    if (['Confirmed Fraud', 'False Positive', 'Resolved'].includes(status)) {
      alert.resolvedAt = new Date();
    } else {
      alert.resolvedAt = null;
    }

    await alert.save();

    // Synchronize linked transaction status
    const txStatusMap = {
      Open: 'Flagged',
      Investigating: 'Under Review',
      'Confirmed Fraud': 'Confirmed Fraud',
      'False Positive': 'Cleared',
      Resolved: 'Approved',
    };

    const nextTxStatus = txStatusMap[status];
    if (nextTxStatus) {
      await Transaction.findByIdAndUpdate(alert.transaction, { status: nextTxStatus });
    }

    const decisionMap = {
      'Confirmed Fraud': 'Confirmed Fraud',
      'False Positive': 'False Positive',
      Resolved: 'Cleared',
      Investigating: 'Pending',
      Open: 'Pending',
    };

    await InvestigationLog.create({
      transaction: alert.transaction,
      alert: alert._id,
      investigator: req.user._id,
      actionType: 'Status Change',
      decision: decisionMap[status] || 'Pending',
      notes: notes
        ? notes.trim()
        : `Alert status updated from "${previousStatus}" to "${status}".`,
      previousStatus,
      newStatus: status,
    });

    const populated = await Alert.findById(alert._id)
      .populate('transaction')
      .populate('assignedTo', 'name email role');

    return res.status(200).json({
      success: true,
      message: `Alert status updated to ${status}.`,
      data: populated,
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getAlerts,
  getNotifications,
  markAlertAsRead,
  markAllAlertsAsRead,
  assignAlert,
  updateAlertStatus,
};
