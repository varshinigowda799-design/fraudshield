/**
 * Validates required environment variables at startup.
 * Strictly enforces strong secrets and MongoDB URI in production.
 */
const validateEnv = (env = process.env) => {
  const errors = [];
  const isProduction = env.NODE_ENV === 'production';

  if (isProduction) {
    if (!env.JWT_SECRET || String(env.JWT_SECRET).length < 32) {
      errors.push('JWT_SECRET must be set to at least 32 characters in production.');
    }

    const weakSecrets = ['secret', 'changeme', 'replace_with_a_strong_random_secret_at_least_32_chars', 'fraudshield_dev_secret_key_change_in_production_2026'];
    if (env.JWT_SECRET && weakSecrets.includes(String(env.JWT_SECRET).trim())) {
      errors.push('JWT_SECRET cannot use a known default or placeholder value in production.');
    }

    if (!env.MONGO_URI || !/^mongodb(\+srv)?:\/\//.test(String(env.MONGO_URI).trim())) {
      errors.push('MONGO_URI must be a valid MongoDB connection string in production.');
    }

    if (env.USE_IN_MEMORY_DB === 'true') {
      errors.push('USE_IN_MEMORY_DB cannot be enabled in production.');
    }

    if (!env.CLIENT_URL || String(env.CLIENT_URL).trim() === '*') {
      errors.push('CLIENT_URL must specify explicit allowed frontend origin(s) in production.');
    }
  } else {
    if (!env.JWT_SECRET) {
      errors.push('JWT_SECRET environment variable is required.');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
};

module.exports = { validateEnv };
