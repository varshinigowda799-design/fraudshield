const express = require('express');
const { body } = require('express-validator');
const {
  register,
  login,
  getMe,
  getAnalysts,
  getUsers,
  updateUserRole,
} = require('../controllers/authController');
const { protect, authorize } = require('../middleware/authMiddleware');
const validateRequest = require('../middleware/validateMiddleware');

const router = express.Router();

router.post(
  '/register',
  [
    body('name').trim().isLength({ min: 2, max: 80 }).withMessage('Name must be 2–80 characters.'),
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required.'),
    body('password')
      .isLength({ min: 8 })
      .withMessage('Password must be at least 8 characters long.'),
    body('department').optional().trim().isLength({ max: 80 }),
  ],
  validateRequest,
  register
);

router.post(
  '/login',
  [
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required.'),
    body('password').notEmpty().withMessage('Password is required.'),
  ],
  validateRequest,
  login
);

router.get('/me', protect, getMe);
router.get('/analysts', protect, authorize('admin', 'analyst'), getAnalysts);
router.get('/users', protect, authorize('admin'), getUsers);

router.patch(
  '/users/:id/role',
  protect,
  authorize('admin'),
  [
    body('role').optional().isIn(['admin', 'analyst']).withMessage('Invalid role.'),
    body('isActive').optional().isBoolean().withMessage('isActive must be boolean.'),
  ],
  validateRequest,
  updateUserRole
);

module.exports = router;
