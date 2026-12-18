const express = require('express');
const { body } = require('express-validator');
const {
  register,
  login,
  logout,
  forgotPassword,
  resetPassword,
  getMe,
  getAnalysts,
  getUsers,
  updateUserRole,
} = require('../controllers/authController');
const { protect, authorize } = require('../middleware/authMiddleware');
const validateRequest = require('../middleware/validateMiddleware');
const {
  loginLimiter,
  registerLimiter,
  passwordResetLimiter,
} = require('../middleware/rateLimitMiddleware');

const router = express.Router();

router.post(
  '/register',
  registerLimiter,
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
  loginLimiter,
  [
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required.'),
    body('password').notEmpty().withMessage('Password is required.'),
  ],
  validateRequest,
  login
);

router.post(
  '/forgot-password',
  passwordResetLimiter,
  [body('email').isEmail().normalizeEmail().withMessage('Valid email is required.')],
  validateRequest,
  forgotPassword
);

router.post(
  '/reset-password',
  passwordResetLimiter,
  [
    body('token').trim().isLength({ min: 16 }).withMessage('Valid reset token is required.'),
    body('password')
      .isLength({ min: 8 })
      .withMessage('New password must be at least 8 characters long.'),
  ],
  validateRequest,
  resetPassword
);

router.post('/logout', protect, logout);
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
