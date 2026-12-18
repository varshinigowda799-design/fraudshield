const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const User = require('../models/User');
const { connectDB, disconnectDB } = require('../config/db');
const { isDefaultDemoCredential } = require('../config/demoConfig');

/**
 * Safely creates a production administrator account from environment variables.
 * Refuses missing fields, short passwords, or known demo default credentials.
 */
const createProductionAdmin = async ({ name, email, password, department = 'Security Operations Center' }) => {
  if (!name || !email || !password) {
    throw new Error('ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD are required.');
  }
  if (password.length < 10) {
    throw new Error('ADMIN_PASSWORD must be at least 10 characters.');
  }
  if (isDefaultDemoCredential(email, password)) {
    throw new Error('Refusing to create an admin with default demo credentials.');
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    throw new Error(`A user with email "${normalizedEmail}" already exists.`);
  }

  return User.create({
    name: String(name).trim(),
    email: normalizedEmail,
    password,
    role: 'admin',
    department: String(department).trim(),
    isDemo: false,
  });
};

if (require.main === module) {
  (async () => {
    try {
      await connectDB();
      const admin = await createProductionAdmin({
        name: process.env.ADMIN_NAME,
        email: process.env.ADMIN_EMAIL,
        password: process.env.ADMIN_PASSWORD,
        department: process.env.ADMIN_DEPARTMENT || 'Security Operations Center',
      });
      console.log(`Created admin user: ${admin.email} (role: ${admin.role})`);
      await disconnectDB();
      process.exit(0);
    } catch (error) {
      console.error('Failed to create admin user:', error.message);
      await disconnectDB().catch(() => {});
      process.exit(1);
    }
  })();
}

module.exports = { createProductionAdmin };
