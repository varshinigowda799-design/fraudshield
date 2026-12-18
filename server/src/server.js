const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('./app');
const { connectDB } = require('./config/db');

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    await connectDB();

    // Optional auto-seed only when running non-production ephemeral in-memory mode
    if (
      process.env.NODE_ENV !== 'production' &&
      process.env.USE_IN_MEMORY_DB === 'true' &&
      process.env.AUTO_SEED_MEMORY !== 'false'
    ) {
      const { seedDemoData } = require('./seed/seedData');
      await seedDemoData({ silent: false });
    }

    app.listen(PORT, () => {
      console.log(`FraudShield API server running on port ${PORT} (${process.env.NODE_ENV || 'development'})`);
    });
  } catch (error) {
    console.error('Failed to start FraudShield server:', error.message);
    process.exit(1);
  }
};

startServer();
