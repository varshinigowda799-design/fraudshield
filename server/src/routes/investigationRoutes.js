const express = require('express');
const { body } = require('express-validator');
const {
  getInvestigationQueue,
  getInvestigationDetails,
  addInvestigationLog,
  exportInvestigationPdf,
} = require('../controllers/investigationController');
const { protect, authorize } = require('../middleware/authMiddleware');
const validateRequest = require('../middleware/validateMiddleware');

const router = express.Router();

router.use(protect, authorize('admin', 'analyst'));

router.get('/queue', getInvestigationQueue);
router.get('/:transactionId/export/pdf', exportInvestigationPdf);
router.get('/:transactionId', getInvestigationDetails);

router.post(
  '/:transactionId/logs',
  [
    body('actionType')
      .optional()
      .isIn(['Note', 'Status Change', 'Decision', 'Assignment'])
      .withMessage('Invalid action type.'),
    body('decision')
      .optional()
      .isIn(['Pending', 'Confirmed Fraud', 'False Positive', 'Escalated', 'Cleared'])
      .withMessage('Invalid investigation decision.'),
    body('notes')
      .trim()
      .isLength({ min: 3, max: 2000 })
      .withMessage('Investigation notes must be between 3 and 2000 characters.'),
  ],
  validateRequest,
  addInvestigationLog
);

module.exports = router;
