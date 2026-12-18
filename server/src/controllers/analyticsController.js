const Transaction = require('../models/Transaction');
const Alert = require('../models/Alert');

/**
 * @desc    Get real-time dashboard KPIs, charts, recent suspicious transactions, and latest alerts
 * @route   GET /api/analytics/dashboard
 * @access  Private (Admin, Analyst)
 */
const getDashboardMetrics = async (req, res, next) => {
  try {
    const [
      summaryAgg,
      riskAgg,
      dailyAgg,
      recentSuspiciousTransactions,
      latestAlerts,
      openAlertsCount,
      unreadAlertsCount,
    ] = await Promise.all([
      Transaction.aggregate([
        {
          $group: {
            _id: null,
            totalTransactions: { $sum: 1 },
            totalAmount: { $sum: '$amount' },
            safeTransactions: {
              $sum: { $cond: [{ $eq: ['$riskLevel', 'Low'] }, 1, 0] },
            },
            suspiciousTransactions: {
              $sum: { $cond: [{ $in: ['$riskLevel', ['Medium', 'High']] }, 1, 0] },
            },
            highRiskTransactions: {
              $sum: { $cond: [{ $eq: ['$riskLevel', 'High'] }, 1, 0] },
            },
            confirmedFraudCases: {
              $sum: { $cond: [{ $eq: ['$status', 'Confirmed Fraud'] }, 1, 0] },
            },
          },
        },
      ]),
      Transaction.aggregate([
        {
          $group: {
            _id: '$riskLevel',
            count: { $sum: 1 },
            totalAmount: { $sum: '$amount' },
          },
        },
      ]),
      Transaction.aggregate([
        {
          $group: {
            _id: {
              $dateToString: { format: '%Y-%m-%d', date: '$timestamp' },
            },
            totalCount: { $sum: 1 },
            safeCount: {
              $sum: { $cond: [{ $eq: ['$riskLevel', 'Low'] }, 1, 0] },
            },
            suspiciousCount: {
              $sum: { $cond: [{ $in: ['$riskLevel', ['Medium', 'High']] }, 1, 0] },
            },
            highRiskCount: {
              $sum: { $cond: [{ $eq: ['$riskLevel', 'High'] }, 1, 0] },
            },
            totalAmount: { $sum: '$amount' },
          },
        },
        { $sort: { _id: -1 } },
        { $limit: 30 },
        { $sort: { _id: 1 } },
      ]),
      Transaction.find({
        $or: [
          { riskLevel: { $in: ['High', 'Medium'] } },
          { status: { $in: ['Flagged', 'Under Review', 'Confirmed Fraud'] } },
        ],
      })
        .sort({ timestamp: -1 })
        .limit(6)
        .lean(),
      Alert.find()
        .sort({ createdAt: -1 })
        .limit(5)
        .populate('transaction', 'transactionId amount location transactionType timestamp')
        .populate('assignedTo', 'name email')
        .lean(),
      Alert.countDocuments({ status: { $in: ['Open', 'Investigating'] } }),
      Alert.countDocuments({ isRead: false }),
    ]);

    const summary = summaryAgg[0] || {
      totalTransactions: 0,
      totalAmount: 0,
      safeTransactions: 0,
      suspiciousTransactions: 0,
      highRiskTransactions: 0,
      confirmedFraudCases: 0,
    };

    const riskMap = new Map(riskAgg.map((r) => [r._id, r]));
    const riskDistribution = ['Low', 'Medium', 'High'].map((level) => {
      const entry = riskMap.get(level);
      return {
        level,
        name: `${level} Risk`,
        count: entry ? entry.count : 0,
        totalAmount: entry ? Number(entry.totalAmount.toFixed(2)) : 0,
      };
    });

    const dailyActivity = dailyAgg.map((d) => ({
      date: d._id,
      totalCount: d.totalCount,
      safeCount: d.safeCount,
      suspiciousCount: d.suspiciousCount,
      highRiskCount: d.highRiskCount,
      totalAmount: Number(d.totalAmount.toFixed(2)),
    }));

    return res.status(200).json({
      success: true,
      data: {
        summary: {
          totalTransactions: summary.totalTransactions,
          safeTransactions: summary.safeTransactions,
          suspiciousTransactions: summary.suspiciousTransactions,
          confirmedFraudCases: summary.confirmedFraudCases,
          totalTransactionAmount: Number((summary.totalAmount || 0).toFixed(2)),
          highRiskTransactions: summary.highRiskTransactions,
          openAlertsCount,
          unreadAlertsCount,
        },
        riskDistribution,
        dailyActivity,
        recentSuspiciousTransactions,
        latestAlerts,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get comprehensive analytics charts data from MongoDB
 * @route   GET /api/analytics/overview
 * @access  Private (Admin, Analyst)
 */
const getAnalyticsOverview = async (req, res, next) => {
  try {
    const { range = '30d' } = req.query;
    const matchStage = {};

    if (range !== 'all') {
      const daysMap = { '7d': 7, '30d': 30, '90d': 90 };
      const days = daysMap[range] || 30;
      const since = new Date();
      since.setDate(since.getDate() - days);
      matchStage.timestamp = { $gte: since };
    }

    const txMatch = Object.keys(matchStage).length > 0 ? [{ $match: matchStage }] : [];

    const [
      dailyTrendsAgg,
      riskDistAgg,
      typeAnalysisAgg,
      alertStatsAgg,
    ] = await Promise.all([
      Transaction.aggregate([
        ...txMatch,
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$timestamp' } },
            totalTransactions: { $sum: 1 },
            totalAmount: { $sum: '$amount' },
            avgRiskScore: { $avg: '$riskScore' },
            safeCount: {
              $sum: { $cond: [{ $eq: ['$riskLevel', 'Low'] }, 1, 0] },
            },
            suspiciousCount: {
              $sum: { $cond: [{ $in: ['$riskLevel', ['Medium', 'High']] }, 1, 0] },
            },
            highRiskCount: {
              $sum: { $cond: [{ $eq: ['$riskLevel', 'High'] }, 1, 0] },
            },
            confirmedFraudCount: {
              $sum: { $cond: [{ $eq: ['$status', 'Confirmed Fraud'] }, 1, 0] },
            },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Transaction.aggregate([
        ...txMatch,
        {
          $group: {
            _id: '$riskLevel',
            count: { $sum: 1 },
            totalAmount: { $sum: '$amount' },
            avgAmount: { $avg: '$amount' },
          },
        },
      ]),
      Transaction.aggregate([
        ...txMatch,
        {
          $group: {
            _id: '$transactionType',
            count: { $sum: 1 },
            totalAmount: { $sum: '$amount' },
            avgAmount: { $avg: '$amount' },
            highRiskCount: {
              $sum: { $cond: [{ $eq: ['$riskLevel', 'High'] }, 1, 0] },
            },
          },
        },
        { $sort: { totalAmount: -1 } },
      ]),
      Alert.aggregate([
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const dailyTrends = dailyTrendsAgg.map((d) => ({
      date: d._id,
      totalTransactions: d.totalTransactions,
      totalAmount: Number(d.totalAmount.toFixed(2)),
      avgRiskScore: Number((d.avgRiskScore || 0).toFixed(1)),
      safeCount: d.safeCount,
      suspiciousCount: d.suspiciousCount,
      highRiskCount: d.highRiskCount,
      confirmedFraudCount: d.confirmedFraudCount,
    }));

    const riskMap = new Map(riskDistAgg.map((r) => [r._id, r]));
    const riskDistribution = ['Low', 'Medium', 'High'].map((level) => {
      const item = riskMap.get(level);
      return {
        level,
        name: `${level} Risk`,
        count: item ? item.count : 0,
        totalAmount: item ? Number(item.totalAmount.toFixed(2)) : 0,
        avgAmount: item ? Number(item.avgAmount.toFixed(2)) : 0,
      };
    });

    const lowCount = riskDistribution.find((r) => r.level === 'Low')?.count || 0;
    const medCount = riskDistribution.find((r) => r.level === 'Medium')?.count || 0;
    const highCount = riskDistribution.find((r) => r.level === 'High')?.count || 0;

    const safeVsSuspicious = [
      { category: 'Safe (Low Risk)', count: lowCount },
      { category: 'Suspicious (Medium + High)', count: medCount + highCount },
    ];

    const amountAnalysisByType = typeAnalysisAgg.map((t) => ({
      transactionType: t._id,
      count: t.count,
      totalAmount: Number(t.totalAmount.toFixed(2)),
      avgAmount: Number(t.avgAmount.toFixed(2)),
      highRiskCount: t.highRiskCount,
    }));

    const alertMap = new Map(alertStatsAgg.map((a) => [a._id, a.count]));
    const alertStatuses = ['Open', 'Investigating', 'Confirmed Fraud', 'False Positive', 'Resolved'];
    const alertResolutionStats = alertStatuses.map((status) => ({
      status,
      count: alertMap.get(status) || 0,
    }));

    return res.status(200).json({
      success: true,
      data: {
        range,
        dailyTrends,
        riskDistribution,
        safeVsSuspicious,
        amountAnalysisByType,
        alertResolutionStats,
      },
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getDashboardMetrics,
  getAnalyticsOverview,
};
