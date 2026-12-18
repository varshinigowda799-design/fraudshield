/**
 * Centralized configuration and guards for non-production demo accounts.
 * Default demo credentials must never be accepted in production (NODE_ENV=production).
 */

const DEFAULT_DEMO_ACCOUNTS = [
  {
    email: 'admin@fraudshield.io',
    defaultPassword: process.env.DEMO_ADMIN_PASSWORD || 'Admin@1234',
    hardcodedDefaultPassword: 'Admin@1234',
    role: 'admin',
  },
  {
    email: 'analyst@fraudshield.io',
    defaultPassword: process.env.DEMO_ANALYST_PASSWORD || 'Analyst@1234',
    hardcodedDefaultPassword: 'Analyst@1234',
    role: 'analyst',
  },
  {
    email: 'sarah.patel@fraudshield.io',
    defaultPassword: process.env.DEMO_ANALYST_PASSWORD || 'Analyst@1234',
    hardcodedDefaultPassword: 'Analyst@1234',
    role: 'analyst',
  },
];

const isProductionEnv = () => process.env.NODE_ENV === 'production';

/**
 * Checks whether the supplied email + password matches any known default demo credentials.
 */
const isDefaultDemoCredential = (email = '', password = '') => {
  const normalizedEmail = String(email).trim().toLowerCase();
  return DEFAULT_DEMO_ACCOUNTS.some(
    (acct) =>
      acct.email === normalizedEmail &&
      (password === acct.hardcodedDefaultPassword || password === acct.defaultPassword)
  );
};

module.exports = {
  DEFAULT_DEMO_ACCOUNTS,
  isProductionEnv,
  isDefaultDemoCredential,
};
