const express = require('express');
const { body } = require('express-validator');
const {
  getAlerts,
  getNotifications,
  markAlertAsRead,
  markAllAlertsAsRead,
  assignAlert,
  updateAlertStatus,
} = require('../controllers/alertController');
const { protect, authorize } = require('../middleware/authMiddleware');
const validateRequest = require('../middleware/validateMiddleware');

const router = express.Router();

const ALERT_STATUSES = [
  'Open',
  'Investigating',
  'Confirmed Fraud',
  'False Positive',
  'Resolved',
];

router.use(protect, authorize('admin', 'analyst'));

router.get('/', getAlerts);
router.get('/notifications', getNotifications);
router.patch('/notifications/read-all', markAllAlertsAsRead);
router.patch('/:id/read', markAlertAsRead);

router.patch(
  '/:id/assign',
  [
    body('assignedTo')
      .optional({ nullable: true, values: 'falsy' })
      .isMongoId()
      .withMessage('assignedTo must be a valid user ID.'),
  ],
  validateRequest,
  assignAlert
);

router.patch(
  '/:id/status',
  [
    body('status')
      .isIn(ALERT_STATUSES)
      .withMessage(`Status must be one of: ${ALERT_STATUSES.join(', ')}`),
    body('notes').optional().trim().isLength({ max: 1000 }),
  ],
  validateRequest,
  updateAlertStatus
);

module.exports = router;
