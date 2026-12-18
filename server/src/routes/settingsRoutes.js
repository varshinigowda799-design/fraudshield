const express = require('express');
const { body } = require('express-validator');
const {
  getSettings,
  updateSettings,
  resetSettings,
} = require('../controllers/settingsController');
const { protect, authorize } = require('../middleware/authMiddleware');
const validateRequest = require('../middleware/validateMiddleware');

const router = express.Router();

router.use(protect);

router.get('/', authorize('admin', 'analyst'), getSettings);

router.put(
  '/',
  authorize('admin'),
  [
    body('highAmount.enabled').optional().isBoolean(),
    body('highAmount.points').optional().isFloat({ min: 0, max: 100 }),
    body('highAmount.multiplier').optional().isFloat({ min: 1, max: 50 }),
    body('highAmount.minThresholdWithHistory').optional().isFloat({ min: 1 }),
    body('highAmount.extremeThresholdNoHistory').optional().isFloat({ min: 1 }),

    body('rapidTransactions.enabled').optional().isBoolean(),
    body('rapidTransactions.points').optional().isFloat({ min: 0, max: 100 }),
    body('rapidTransactions.windowMinutes').optional().isInt({ min: 1, max: 1440 }),
    body('rapidTransactions.minPriorCountInWindow').optional().isInt({ min: 1, max: 100 }),

    body('newDevice.enabled').optional().isBoolean(),
    body('newDevice.points').optional().isFloat({ min: 0, max: 100 }),

    body('newLocation.enabled').optional().isBoolean(),
    body('newLocation.points').optional().isFloat({ min: 0, max: 100 }),

    body('unusualTime.enabled').optional().isBoolean(),
    body('unusualTime.points').optional().isFloat({ min: 0, max: 100 }),
    body('unusualTime.startHour').optional().isInt({ min: 0, max: 23 }),
    body('unusualTime.endHour').optional().isInt({ min: 0, max: 24 }),

    body('impossibleTravel.enabled').optional().isBoolean(),
    body('impossibleTravel.points').optional().isFloat({ min: 0, max: 100 }),
    body('impossibleTravel.maxSpeedKmh').optional().isFloat({ min: 50, max: 10000 }),
    body('impossibleTravel.minDistanceKm').optional().isFloat({ min: 1, max: 20000 }),
    body('impossibleTravel.lookbackHours').optional().isInt({ min: 1, max: 720 }),

    body('sharedDevice.enabled').optional().isBoolean(),
    body('sharedDevice.points').optional().isFloat({ min: 0, max: 100 }),
    body('sharedDevice.lookbackHours').optional().isInt({ min: 1, max: 2160 }),
    body('sharedDevice.minDistinctAccounts').optional().isInt({ min: 2, max: 50 }),

    body('sharedIp.enabled').optional().isBoolean(),
    body('sharedIp.points').optional().isFloat({ min: 0, max: 29 }),
    body('sharedIp.rapidBurstPoints').optional().isFloat({ min: 0, max: 29 }),
    body('sharedIp.lookbackHours').optional().isInt({ min: 1, max: 2160 }),
    body('sharedIp.minDistinctAccounts').optional().isInt({ min: 2, max: 100 }),
    body('sharedIp.burstWindowMinutes').optional().isInt({ min: 1, max: 1440 }),
    body('sharedIp.burstMinDistinctAccounts').optional().isInt({ min: 2, max: 100 }),
  ],
  validateRequest,
  updateSettings
);

router.post('/reset', authorize('admin'), resetSettings);

module.exports = router;
