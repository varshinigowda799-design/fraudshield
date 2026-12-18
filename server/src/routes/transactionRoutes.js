const express = require('express');
const { body } = require('express-validator');
const {
  getTransactions,
  getTransactionById,
  createTransaction,
  updateTransaction,
  reanalyzeTransaction,
  getCustomerHistory,
  exportTransactionsCsv,
} = require('../controllers/transactionController');
const { protect, authorize } = require('../middleware/authMiddleware');
const validateRequest = require('../middleware/validateMiddleware');

const router = express.Router();

const TRANSACTION_TYPES = ['Transfer', 'Payment', 'Withdrawal', 'Purchase', 'Deposit'];
const TRANSACTION_STATUSES = [
  'Approved',
  'Under Review',
  'Flagged',
  'Confirmed Fraud',
  'Cleared',
  'Blocked',
];

const optionalCoordinate = (fieldName, min, max) =>
  body(fieldName)
    .optional({ nullable: true })
    .custom((value) => {
      if (value === '' || value === null || value === undefined) return true;
      const num = Number(value);
      if (!Number.isFinite(num) || num < min || num > max) {
        throw new Error(`${fieldName} must be a number between ${min} and ${max}.`);
      }
      return true;
    });

router.use(protect, authorize('admin', 'analyst'));

router.get('/', getTransactions);
router.get('/export/csv', exportTransactionsCsv);
router.get('/customer/:customerId/history', getCustomerHistory);
router.get('/:id', getTransactionById);

router.post(
  '/',
  [
    body('transactionId').optional().trim().isLength({ min: 3, max: 50 }),
    body('customerId').trim().notEmpty().withMessage('Customer ID is required.'),
    body('amount').isFloat({ gt: 0 }).withMessage('Amount must be a positive number.'),
    body('transactionType')
      .isIn(TRANSACTION_TYPES)
      .withMessage(`Transaction type must be one of: ${TRANSACTION_TYPES.join(', ')}`),
    body('location').trim().notEmpty().withMessage('Location is required.'),
    optionalCoordinate('latitude', -90, 90),
    optionalCoordinate('longitude', -180, 180),
    body('deviceId').trim().notEmpty().withMessage('Device ID is required.'),
    body('ipAddress')
      .optional({ values: 'falsy' })
      .isIP()
      .withMessage('IP address must be valid IPv4 or IPv6.'),
    body('timestamp').optional({ values: 'falsy' }).isISO8601().withMessage('Invalid date/time.'),
    body('notes').optional().trim().isLength({ max: 1000 }),
  ],
  validateRequest,
  createTransaction
);

// Only Admin users may edit transaction records directly
router.put(
  '/:id',
  authorize('admin'),
  [
    body('amount').optional().isFloat({ gt: 0 }).withMessage('Amount must be a positive number.'),
    body('transactionType').optional().isIn(TRANSACTION_TYPES),
    body('location').optional().trim().notEmpty().withMessage('Location cannot be empty.'),
    optionalCoordinate('latitude', -90, 90),
    optionalCoordinate('longitude', -180, 180),
    body('deviceId').optional().trim().notEmpty().withMessage('Device ID cannot be empty.'),
    body('ipAddress')
      .optional({ values: 'falsy' })
      .isIP()
      .withMessage('IP address must be valid IPv4 or IPv6.'),
    body('status').optional().isIn(TRANSACTION_STATUSES),
    body('notes').optional().trim().isLength({ max: 1000 }),
  ],
  validateRequest,
  updateTransaction
);

router.post('/:id/analyze', reanalyzeTransaction);

module.exports = router;
