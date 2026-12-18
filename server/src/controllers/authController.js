const User = require('../models/User');
const generateToken = require('../utils/generateToken');
const { sanitizeText } = require('../utils/sanitize');
const { isProductionEnv, isDefaultDemoCredential } = require('../config/demoConfig');

/**
 * @desc    Register a new analyst user
 * @route   POST /api/auth/register
 * @access  Public
 */
const register = async (req, res, next) => {
  try {
    const name = sanitizeText(req.body.name);
    const email = String(req.body.email).trim().toLowerCase();
    const { password } = req.body;
    const department = sanitizeText(req.body.department || 'Fraud Operations');

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email already exists.',
      });
    }

    // Security: public registration always creates an 'analyst' account to prevent privilege escalation.
    const user = await User.create({
      name,
      email,
      password,
      role: 'analyst',
      department,
    });

    const token = generateToken(user);

    return res.status(201).json({
      success: true,
      message: 'Account registered successfully.',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Authenticate user and return JWT
 * @route   POST /api/auth/login
 * @access  Public
 */
const login = async (req, res, next) => {
  try {
    const email = String(req.body.email).trim().toLowerCase();
    const { password } = req.body;

    if (isProductionEnv() && isDefaultDemoCredential(email, password)) {
      return res.status(403).json({
        success: false,
        message: 'Default demo credentials cannot be used in production.',
      });
    }

    const user = await User.findOne({ email }).select('+password');
    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    if (isProductionEnv() && user.isDemo) {
      return res.status(403).json({
        success: false,
        message: 'Demo accounts are disabled in production.',
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    user.lastLogin = new Date();
    await user.save({ validateBeforeSave: false });

    const token = generateToken(user);

    return res.status(200).json({
      success: true,
      message: 'Login successful.',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        lastLogin: user.lastLogin,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Get current logged-in user profile
 * @route   GET /api/auth/me
 * @access  Private
 */
const getMe = async (req, res) => {
  res.status(200).json({
    success: true,
    user: {
      id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
      department: req.user.department,
      lastLogin: req.user.lastLogin,
      createdAt: req.user.createdAt,
    },
  });
};

/**
 * @desc    Get list of active analysts/admins for alert assignment
 * @route   GET /api/auth/analysts
 * @access  Private (Admin, Analyst)
 */
const getAnalysts = async (req, res, next) => {
  try {
    const users = await User.find({ isActive: true })
      .select('name email role department createdAt')
      .sort({ role: 1, name: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      data: users,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    List all users including inactive accounts (Admin only)
 * @route   GET /api/auth/users
 * @access  Private (Admin)
 */
const getUsers = async (req, res, next) => {
  try {
    const users = await User.find()
      .select('name email role department isActive lastLogin createdAt')
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      data: users,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Update user role or active status (Admin only)
 * @route   PATCH /api/auth/users/:id/role
 * @access  Private (Admin)
 */
const updateUserRole = async (req, res, next) => {
  try {
    const { role, isActive } = req.body;
    const targetUser = await User.findById(req.params.id);

    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    if (String(targetUser._id) === String(req.user._id)) {
      return res.status(400).json({
        success: false,
        message: 'You cannot modify your own role or active status.',
      });
    }

    if (role && ['admin', 'analyst'].includes(role)) {
      targetUser.role = role;
    }
    if (typeof isActive === 'boolean') {
      targetUser.isActive = isActive;
    }

    await targetUser.save();

    return res.status(200).json({
      success: true,
      message: 'User permissions updated.',
      data: {
        _id: targetUser._id,
        id: targetUser._id,
        name: targetUser.name,
        email: targetUser.email,
        role: targetUser.role,
        department: targetUser.department,
        isActive: targetUser.isActive,
      },
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  register,
  login,
  getMe,
  getAnalysts,
  getUsers,
  updateUserRole,
};
