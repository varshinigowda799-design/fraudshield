const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const User = require('../models/User');
const Transaction = require('../models/Transaction');
const Alert = require('../models/Alert');
const InvestigationLog = require('../models/InvestigationLog');
const { connectDB, disconnectDB } = require('../config/db');
const {
  analyzeTransactionRisk,
  ensureAlertForHighRiskTransaction,
} = require('../services/fraudDetectionService');

const daysAgoAtUtc = (daysAgo, hourUtc = 14, minuteUtc = 15) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - daysAgo);
  date.setUTCHours(hourUtc, minuteUtc, 0, 0);
  return date;
};

const seedDatabase = async ({ silent = false } = {}) => {
  const log = (...args) => {
    if (!silent) console.log(...args);
  };

  // Clear existing collections for clean deterministic seeding
  await Promise.all([
    InvestigationLog.deleteMany({}),
    Alert.deleteMany({}),
    Transaction.deleteMany({}),
    User.deleteMany({}),
  ]);

  // 1. Seed Users (passwords hashed automatically by User pre-save hook)
  const admin = await User.create({
    name: 'Elena Vance',
    email: 'admin@fraudshield.io',
    password: 'Admin@1234',
    role: 'admin',
    department: 'Security Operations Center',
  });

  const analyst1 = await User.create({
    name: 'Marcus Chen',
    email: 'analyst@fraudshield.io',
    password: 'Analyst@1234',
    role: 'analyst',
    department: 'Transaction Risk Desk',
  });

  const analyst2 = await User.create({
    name: 'Sarah Patel',
    email: 'sarah.patel@fraudshield.io',
    password: 'Analyst@1234',
    role: 'analyst',
    department: 'Financial Crime Unit',
  });

  // 2. Chronologically ordered fictional transactions so customer baselines build naturally
  const rawTransactions = [
    // CUST-1001 baseline + later high-risk takeover
    { transactionId: 'TXN-FS-1001', customerId: 'CUST-1001', amount: 145.5, transactionType: 'Purchase', location: 'New York, US', deviceId: 'DEV-IPHONE-101', ipAddress: '192.0.2.10', timestamp: daysAgoAtUtc(13, 15, 20) },
    { transactionId: 'TXN-FS-1002', customerId: 'CUST-1001', amount: 210.0, transactionType: 'Payment', location: 'New York, US', deviceId: 'DEV-IPHONE-101', ipAddress: '192.0.2.10', timestamp: daysAgoAtUtc(11, 17, 45) },
    { transactionId: 'TXN-FS-1003', customerId: 'CUST-1001', amount: 185.75, transactionType: 'Purchase', location: 'New York, US', deviceId: 'DEV-IPHONE-101', ipAddress: '192.0.2.10', timestamp: daysAgoAtUtc(9, 12, 10) },

    // CUST-1002 baseline
    { transactionId: 'TXN-FS-1004', customerId: 'CUST-1002', amount: 520.0, transactionType: 'Transfer', location: 'London, UK', deviceId: 'DEV-MAC-202', ipAddress: '198.51.100.22', timestamp: daysAgoAtUtc(12, 11, 5) },
    { transactionId: 'TXN-FS-1005', customerId: 'CUST-1002', amount: 480.25, transactionType: 'Payment', location: 'London, UK', deviceId: 'DEV-MAC-202', ipAddress: '198.51.100.22', timestamp: daysAgoAtUtc(10, 14, 30) },
    { transactionId: 'TXN-FS-1006', customerId: 'CUST-1002', amount: 610.0, transactionType: 'Deposit', location: 'London, UK', deviceId: 'DEV-MAC-202', ipAddress: '198.51.100.22', timestamp: daysAgoAtUtc(8, 16, 0) },

    // CUST-1003 baseline + medium risk (new location + unusual time = 30)
    { transactionId: 'TXN-FS-1007', customerId: 'CUST-1003', amount: 95.0, transactionType: 'Purchase', location: 'Toronto, CA', deviceId: 'DEV-PIXEL-303', ipAddress: '203.0.113.15', timestamp: daysAgoAtUtc(10, 18, 10) },
    { transactionId: 'TXN-FS-1008', customerId: 'CUST-1003', amount: 120.4, transactionType: 'Withdrawal', location: 'Toronto, CA', deviceId: 'DEV-PIXEL-303', ipAddress: '203.0.113.15', timestamp: daysAgoAtUtc(7, 13, 40) },
    { transactionId: 'TXN-FS-1009', customerId: 'CUST-1003', amount: 135.0, transactionType: 'Purchase', location: 'Montreal, CA', deviceId: 'DEV-PIXEL-303', ipAddress: '203.0.113.88', timestamp: daysAgoAtUtc(6, 2, 15) },

    // CUST-1004 baseline + rapid burst + high risk
    { transactionId: 'TXN-FS-1010', customerId: 'CUST-1004', amount: 300.0, transactionType: 'Payment', location: 'Chicago, US', deviceId: 'DEV-WIN-404', ipAddress: '192.0.2.44', timestamp: daysAgoAtUtc(9, 10, 0) },
    { transactionId: 'TXN-FS-1011', customerId: 'CUST-1004', amount: 275.0, transactionType: 'Purchase', location: 'Chicago, US', deviceId: 'DEV-WIN-404', ipAddress: '192.0.2.44', timestamp: daysAgoAtUtc(6, 15, 20) },
    // Rapid sequence within 8 minutes for CUST-1004
    { transactionId: 'TXN-FS-1012', customerId: 'CUST-1004', amount: 420.0, transactionType: 'Transfer', location: 'Chicago, US', deviceId: 'DEV-WIN-404', ipAddress: '192.0.2.44', timestamp: daysAgoAtUtc(5, 3, 10) },
    { transactionId: 'TXN-FS-1013', customerId: 'CUST-1004', amount: 450.0, transactionType: 'Transfer', location: 'Chicago, US', deviceId: 'DEV-WIN-404', ipAddress: '192.0.2.44', timestamp: daysAgoAtUtc(5, 3, 13) },
    { transactionId: 'TXN-FS-1014', customerId: 'CUST-1004', amount: 490.0, transactionType: 'Transfer', location: 'Chicago, US', deviceId: 'DEV-WIN-404', ipAddress: '192.0.2.44', timestamp: daysAgoAtUtc(5, 3, 16) },
    // 4th rapid tx + high amount + new device + unusual time -> High Risk
    { transactionId: 'TXN-FS-1015', customerId: 'CUST-1004', amount: 4800.0, transactionType: 'Transfer', location: 'Chicago, US', deviceId: 'DEV-UNKNOWN-991', ipAddress: '198.51.100.99', timestamp: daysAgoAtUtc(5, 3, 18) },

    // CUST-1001 High-risk account takeover (High amount + New device + New location + Unusual hour = 75)
    { transactionId: 'TXN-FS-1016', customerId: 'CUST-1001', amount: 6400.0, transactionType: 'Transfer', location: 'Bucharest, RO', deviceId: 'DEV-LINUX-778', ipAddress: '203.0.113.210', timestamp: daysAgoAtUtc(4, 2, 35) },

    // CUST-1005 normal transactions + medium risk new device + new location (35)
    { transactionId: 'TXN-FS-1017', customerId: 'CUST-1005', amount: 88.0, transactionType: 'Purchase', location: 'Austin, US', deviceId: 'DEV-AND-505', ipAddress: '192.0.2.55', timestamp: daysAgoAtUtc(8, 19, 0) },
    { transactionId: 'TXN-FS-1018', customerId: 'CUST-1005', amount: 112.5, transactionType: 'Payment', location: 'Austin, US', deviceId: 'DEV-AND-505', ipAddress: '192.0.2.55', timestamp: daysAgoAtUtc(5, 20, 15) },
    { transactionId: 'TXN-FS-1019', customerId: 'CUST-1005', amount: 240.0, transactionType: 'Purchase', location: 'Dallas, US', deviceId: 'DEV-IPAD-509', ipAddress: '192.0.2.60', timestamp: daysAgoAtUtc(3, 16, 45) },

    // CUST-1002 High-risk anomalous withdrawal (High amount + New device + New location = 65)
    { transactionId: 'TXN-FS-1020', customerId: 'CUST-1002', amount: 9250.0, transactionType: 'Withdrawal', location: 'Lagos, NG', deviceId: 'DEV-TOR-884', ipAddress: '198.51.100.240', timestamp: daysAgoAtUtc(3, 11, 20) },

    // CUST-1006 normal transactions + false positive medium/high case
    { transactionId: 'TXN-FS-1021', customerId: 'CUST-1006', amount: 650.0, transactionType: 'Deposit', location: 'Seattle, US', deviceId: 'DEV-MAC-606', ipAddress: '192.0.2.70', timestamp: daysAgoAtUtc(7, 17, 10) },
    { transactionId: 'TXN-FS-1022', customerId: 'CUST-1006', amount: 720.0, transactionType: 'Payment', location: 'Seattle, US', deviceId: 'DEV-MAC-606', ipAddress: '192.0.2.70', timestamp: daysAgoAtUtc(4, 18, 25) },
    { transactionId: 'TXN-FS-1023', customerId: 'CUST-1006', amount: 3100.0, transactionType: 'Purchase', location: 'Vancouver, CA', deviceId: 'DEV-IPHONE-609', ipAddress: '203.0.113.71', timestamp: daysAgoAtUtc(2, 14, 5) },

    // CUST-1007 normal activity
    { transactionId: 'TXN-FS-1024', customerId: 'CUST-1007', amount: 64.9, transactionType: 'Purchase', location: 'Boston, US', deviceId: 'DEV-IPHONE-707', ipAddress: '192.0.2.80', timestamp: daysAgoAtUtc(6, 13, 0) },
    { transactionId: 'TXN-FS-1025', customerId: 'CUST-1007', amount: 118.0, transactionType: 'Payment', location: 'Boston, US', deviceId: 'DEV-IPHONE-707', ipAddress: '192.0.2.80', timestamp: daysAgoAtUtc(3, 15, 30) },
    { transactionId: 'TXN-FS-1026', customerId: 'CUST-1007', amount: 92.25, transactionType: 'Purchase', location: 'Boston, US', deviceId: 'DEV-IPHONE-707', ipAddress: '192.0.2.80', timestamp: daysAgoAtUtc(1, 16, 40) },

    // CUST-1008 baseline + recent high-risk alert (today / yesterday)
    { transactionId: 'TXN-FS-1027', customerId: 'CUST-1008', amount: 190.0, transactionType: 'Purchase', location: 'Singapore, SG', deviceId: 'DEV-S24-808', ipAddress: '203.0.113.120', timestamp: daysAgoAtUtc(4, 9, 10) },
    { transactionId: 'TXN-FS-1028', customerId: 'CUST-1008', amount: 230.0, transactionType: 'Payment', location: 'Singapore, SG', deviceId: 'DEV-S24-808', ipAddress: '203.0.113.120', timestamp: daysAgoAtUtc(2, 10, 50) },
    { transactionId: 'TXN-FS-1029', customerId: 'CUST-1008', amount: 7850.0, transactionType: 'Transfer', location: 'Moscow, RU', deviceId: 'DEV-EMU-999', ipAddress: '198.51.100.175', timestamp: daysAgoAtUtc(1, 1, 45) },
    { transactionId: 'TXN-FS-1030', customerId: 'CUST-1008', amount: 155.0, transactionType: 'Purchase', location: 'Singapore, SG', deviceId: 'DEV-S24-808', ipAddress: '203.0.113.120', timestamp: daysAgoAtUtc(0, 12, 10) },
  ];

  const createdTransactions = [];
  const createdAlerts = [];

  for (const txInput of rawTransactions) {
    const riskAnalysis = await analyzeTransactionRisk(txInput);
    const tx = await Transaction.create({
      ...txInput,
      riskScore: riskAnalysis.riskScore,
      riskLevel: riskAnalysis.riskLevel,
      status: riskAnalysis.recommendedStatus,
      triggeredRules: riskAnalysis.triggeredRules,
      createdBy: admin._id,
    });
    createdTransactions.push(tx);

    const { alert, created } = await ensureAlertForHighRiskTransaction(tx);
    if (created && alert) {
      createdAlerts.push(alert);
    }
  }

  // 3. Add realistic investigation outcomes to a subset of alerts so Analytics & Investigation Center are rich
  const findTx = (code) => createdTransactions.find((t) => t.transactionId === code);

  const tx1016 = findTx('TXN-FS-1016');
  const alert1016 = createdAlerts.find((a) => String(a.transaction) === String(tx1016?._id));
  if (tx1016 && alert1016) {
    alert1016.status = 'Confirmed Fraud';
    alert1016.assignedTo = analyst1._id;
    alert1016.isRead = true;
    alert1016.readAt = daysAgoAtUtc(3, 9, 0);
    alert1016.resolvedAt = daysAgoAtUtc(3, 11, 30);
    await alert1016.save();

    tx1016.status = 'Confirmed Fraud';
    await tx1016.save();

    await InvestigationLog.create([
      {
        transaction: tx1016._id,
        alert: alert1016._id,
        investigator: admin._id,
        actionType: 'Assignment',
        decision: 'Pending',
        notes: 'Assigned urgent high-risk account takeover alert to Marcus Chen.',
        previousStatus: 'Open',
        newStatus: 'Investigating',
      },
      {
        transaction: tx1016._id,
        alert: alert1016._id,
        investigator: analyst1._id,
        actionType: 'Decision',
        decision: 'Confirmed Fraud',
        notes: 'Verified with customer CUST-1001: Bucharest transfer on unrecognized Linux device was unauthorized. Account locked and chargeback initiated.',
        previousStatus: 'Flagged',
        newStatus: 'Confirmed Fraud',
      },
    ]);
  }

  const tx1023 = findTx('TXN-FS-1023');
  const alert1023 = createdAlerts.find((a) => String(a.transaction) === String(tx1023?._id));
  if (tx1023 && alert1023) {
    alert1023.status = 'False Positive';
    alert1023.assignedTo = analyst2._id;
    alert1023.isRead = true;
    alert1023.readAt = daysAgoAtUtc(1, 10, 0);
    alert1023.resolvedAt = daysAgoAtUtc(1, 11, 0);
    await alert1023.save();

    tx1023.status = 'Cleared';
    await tx1023.save();

    await InvestigationLog.create({
      transaction: tx1023._id,
      alert: alert1023._id,
      investigator: analyst2._id,
      actionType: 'Decision',
      decision: 'False Positive',
      notes: 'Customer confirmed travel in Vancouver and purchase from new iPhone via 2FA verification.',
      previousStatus: 'Flagged',
      newStatus: 'Cleared',
    });
  }

  const tx1020 = findTx('TXN-FS-1020');
  const alert1020 = createdAlerts.find((a) => String(a.transaction) === String(tx1020?._id));
  if (tx1020 && alert1020) {
    alert1020.status = 'Investigating';
    alert1020.assignedTo = analyst1._id;
    alert1020.isRead = true;
    alert1020.readAt = daysAgoAtUtc(2, 14, 0);
    await alert1020.save();

    tx1020.status = 'Under Review';
    await tx1020.save();

    await InvestigationLog.create({
      transaction: tx1020._id,
      alert: alert1020._id,
      investigator: analyst1._id,
      actionType: 'Note',
      decision: 'Pending',
      notes: 'Reached out to cardholder for out-of-country withdrawal verification; awaiting callback.',
      previousStatus: 'Flagged',
      newStatus: 'Under Review',
    });
  }

  log(`Seeded ${createdTransactions.length} transactions, ${createdAlerts.length} alerts, and 3 users.`);
  return {
    users: [admin, analyst1, analyst2],
    transactionCount: createdTransactions.length,
    alertCount: createdAlerts.length,
  };
};

if (require.main === module) {
  (async () => {
    try {
      await connectDB();
      await seedDatabase();
      await disconnectDB();
      process.exit(0);
    } catch (error) {
      console.error('Seeding failed:', error);
      process.exit(1);
    }
  })();
}

module.exports = { seedDatabase };
