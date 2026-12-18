const express = require('express');
const {
  getDashboardMetrics,
  getAnalyticsOverview,
} = require('../controllers/analyticsController');
const { protect, authorize } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(protect, authorize('admin', 'analyst'));

router.get('/dashboard', getDashboardMetrics);
router.get('/overview', getAnalyticsOverview);

module.exports = router;
