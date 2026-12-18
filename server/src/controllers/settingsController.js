const FraudRuleSettings = require('../models/FraudRuleSettings');
const { getDefaultSettingsPayload, buildRuntimeConfig } = require('../config/fraudConfig');

/**
 * Retrieves the singleton FraudRuleSettings document, creating defaults if missing.
 */
const getOrCreateSettingsDocument = async () => {
  let settings = await FraudRuleSettings.findOne({ key: 'default' });
  if (!settings) {
    try {
      settings = await FraudRuleSettings.create({
        key: 'default',
        ...getDefaultSettingsPayload(),
      });
    } catch (error) {
      if (error.code === 11000) {
        settings = await FraudRuleSettings.findOne({ key: 'default' });
      } else {
        throw error;
      }
    }
  }
  return settings;
};

/**
 * @desc    Get persisted fraud detection rule settings
 * @route   GET /api/settings
 * @access  Private (Admin, Analyst)
 */
const getSettings = async (req, res, next) => {
  try {
    const settings = await getOrCreateSettingsDocument();
    const populated = await FraudRuleSettings.findById(settings._id)
      .populate('updatedBy', 'name email role')
      .lean();

    return res.status(200).json({
      success: true,
      data: populated,
      runtimeConfig: buildRuntimeConfig(populated),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Update fraud detection rule settings (Admin only)
 * @route   PUT /api/settings
 * @access  Private (Admin)
 */
const updateSettings = async (req, res, next) => {
  try {
    const settings = await getOrCreateSettingsDocument();
    const allowedSections = [
      'highAmount',
      'rapidTransactions',
      'newDevice',
      'newLocation',
      'unusualTime',
      'impossibleTravel',
      'sharedDevice',
      'sharedIp',
    ];

    for (const section of allowedSections) {
      if (req.body[section] && typeof req.body[section] === 'object') {
        const current = settings[section] ? settings[section].toObject() : {};
        settings[section] = {
          ...current,
          ...req.body[section],
        };
      }
    }

    settings.updatedBy = req.user._id;
    await settings.save();

    const populated = await FraudRuleSettings.findById(settings._id)
      .populate('updatedBy', 'name email role')
      .lean();

    return res.status(200).json({
      success: true,
      message: 'Fraud rule settings updated successfully.',
      data: populated,
      runtimeConfig: buildRuntimeConfig(populated),
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    Reset fraud detection rule settings to sensible defaults (Admin only)
 * @route   POST /api/settings/reset
 * @access  Private (Admin)
 */
const resetSettings = async (req, res, next) => {
  try {
    const settings = await getOrCreateSettingsDocument();
    const defaults = getDefaultSettingsPayload();

    Object.entries(defaults).forEach(([section, values]) => {
      settings[section] = values;
    });
    settings.updatedBy = req.user._id;
    await settings.save();

    const populated = await FraudRuleSettings.findById(settings._id)
      .populate('updatedBy', 'name email role')
      .lean();

    return res.status(200).json({
      success: true,
      message: 'Fraud rule settings reset to defaults.',
      data: populated,
      runtimeConfig: buildRuntimeConfig(populated),
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getOrCreateSettingsDocument,
  getSettings,
  updateSettings,
  resetSettings,
};
