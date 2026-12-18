const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

process.env.JWT_SECRET = 'test_jwt_secret_for_fraudshield_suite';
process.env.NODE_ENV = 'test';

const app = require('../src/app');
const User = require('../src/models/User');
const Transaction = require('../src/models/Transaction');
const Alert = require('../src/models/Alert');
const InvestigationLog = require('../src/models/InvestigationLog');
const { ensureAlertForHighRiskTransaction } = require('../src/services/fraudDetectionService');
const { seedDemoData } = require('../src/seed/seedData');

let mongoServer;
let adminToken;
let analystToken;

test.before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri('fraudshield_test'));
  await seedDemoData({ silent: true });

  const adminLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'admin@fraudshield.io', password: 'Admin@1234' });
  assert.equal(adminLogin.status, 200);
  adminToken = adminLogin.body.token;

  const analystLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'analyst@fraudshield.io', password: 'Analyst@1234' });
  assert.equal(analystLogin.status, 200);
  analystToken = analystLogin.body.token;
});

test.after(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

test('Protected routes reject unauthenticated requests', async () => {
  const res = await request(app).get('/api/transactions');
  assert.equal(res.status, 401);
});

test('RBAC prevents analyst from editing transactions directly', async () => {
  const tx = await Transaction.findOne({ transactionId: 'TXN-FS-1001' });
  const res = await request(app)
    .put(`/api/transactions/${tx._id}`)
    .set('Authorization', `Bearer ${analystToken}`)
    .send({ notes: 'Unauthorized edit attempt' });
  assert.equal(res.status, 403);
});

test('Creating a high-risk transaction calculates score, creates single alert, and updates dashboard', async () => {
  // CUST-1001 has prior New York / DEV-IPHONE-101 / ~$180 baseline
  const createRes = await request(app)
    .post('/api/transactions')
    .set('Authorization', `Bearer ${analystToken}`)
    .send({
      customerId: 'CUST-1001',
      amount: 7500,
      transactionType: 'Transfer',
      location: 'Tokyo, JP',
      deviceId: 'DEV-ANDROID-NEW-9',
      ipAddress: '203.0.113.55',
      timestamp: '2026-12-17T02:15:00.000Z',
    });

  assert.equal(createRes.status, 201);
  const { transaction, alert, alertCreated } = createRes.body.data;
  assert.equal(transaction.riskLevel, 'High');
  assert.ok(transaction.riskScore >= 60);
  assert.equal(transaction.status, 'Flagged');
  assert.equal(alertCreated, true);
  assert.ok(alert);

  // Calling ensureAlertForHighRiskTransaction again must NOT create duplicate alerts
  const secondCheck = await ensureAlertForHighRiskTransaction(transaction);
  assert.equal(secondCheck.created, false);
  const alertCount = await Alert.countDocuments({ transaction: transaction._id });
  assert.equal(alertCount, 1);

  // Investigation log submission updates transaction and alert
  const invRes = await request(app)
    .post(`/api/investigations/${transaction._id}/logs`)
    .set('Authorization', `Bearer ${analystToken}`)
    .send({
      actionType: 'Decision',
      decision: 'Confirmed Fraud',
      notes: 'Confirmed unauthorized international wire from unrecognized Android device.',
    });

  assert.equal(invRes.status, 201);
  assert.equal(invRes.body.data.transaction.status, 'Confirmed Fraud');
  assert.equal(invRes.body.data.alert.status, 'Confirmed Fraud');

  // Dashboard reflects dynamic MongoDB totals
  const dashRes = await request(app)
    .get('/api/analytics/dashboard')
    .set('Authorization', `Bearer ${adminToken}`);

  assert.equal(dashRes.status, 200);
  assert.ok(dashRes.body.data.summary.totalTransactions >= 31);
  assert.ok(dashRes.body.data.summary.confirmedFraudCases >= 2);
});

test('Admin can list team users and update role, while analyst is forbidden', async () => {
  const analystRes = await request(app)
    .get('/api/auth/users')
    .set('Authorization', `Bearer ${analystToken}`);
  assert.equal(analystRes.status, 403);

  const listRes = await request(app)
    .get('/api/auth/users')
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(listRes.status, 200);
  assert.ok(listRes.body.data.length >= 3);

  const target = listRes.body.data.find((u) => u.email === 'sarah.patel@fraudshield.io');
  assert.ok(target);

  const updateRes = await request(app)
    .patch(`/api/auth/users/${target._id}/role`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ role: 'admin', isActive: false });
  assert.equal(updateRes.status, 200);
  assert.equal(updateRes.body.data.role, 'admin');
  assert.equal(updateRes.body.data.isActive, false);
});

test('Issue 1: seedDemoData refuses production and never deletes existing records', async () => {
  const customUser = await User.create({
    name: 'Prod Guardian',
    email: 'guardian@enterprise.example',
    password: 'StrongPassword@99',
    role: 'admin',
    department: 'Security Operations Center',
    isDemo: false,
  });

  const customTx = await Transaction.create({
    transactionId: 'TXN-CUSTOM-PRESERVE',
    customerId: 'CUST-PRESERVE',
    amount: 420.0,
    transactionType: 'Payment',
    location: 'Boston, US',
    deviceId: 'DEV-PRESERVE-1',
    timestamp: new Date('2026-12-10T15:00:00.000Z'),
    riskScore: 0,
    riskLevel: 'Low',
    status: 'Approved',
    createdBy: customUser._id,
  });

  const customAlert = await Alert.create({
    alertId: 'ALT-CUSTOM-PRESERVE',
    transaction: customTx._id,
    customerId: 'CUST-PRESERVE',
    severity: 'High',
    riskScore: 80,
    reasons: ['Preserve test alert'],
    status: 'Open',
  });

  const customLog = await InvestigationLog.create({
    transaction: customTx._id,
    alert: customAlert._id,
    investigator: customUser._id,
    actionType: 'Note',
    decision: 'Pending',
    notes: 'Existing investigation note must never be deleted by seed script.',
  });

  // Production guard check
  const prevEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    await assert.rejects(
      () => seedDemoData({ silent: true }),
      /production/i
    );
  } finally {
    process.env.NODE_ENV = prevEnv;
  }

  // Non-destructive re-run in non-production preserves all existing documents
  await seedDemoData({ silent: true });

  assert.ok(await User.findById(customUser._id));
  assert.ok(await Transaction.findById(customTx._id));
  assert.ok(await Alert.findById(customAlert._id));
  assert.ok(await InvestigationLog.findById(customLog._id));
});

test('Issue 2: Re-scoring updates linked alerts, resolves stale alerts on drop, and preserves investigation history', async () => {
  // Create a High-Risk transaction for CUST-1001 (known baseline: New York, US / DEV-IPHONE-101 / ~$180)
  // High amount (+30) + New device (+15) + New location (+20) + Unusual hour 02:00 UTC (+10) = 75 (High)
  const createRes = await request(app)
    .post('/api/transactions')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      customerId: 'CUST-1001',
      amount: 6500,
      transactionType: 'Transfer',
      location: 'Berlin, DE',
      deviceId: 'DEV-UNKNOWN-RESCORE',
      timestamp: '2026-12-16T02:00:00.000Z',
    });

  assert.equal(createRes.status, 201);
  const txId = createRes.body.data.transaction._id;
  const initialAlertId = createRes.body.data.alert._id;
  assert.equal(createRes.body.data.transaction.riskScore, 75);
  assert.equal(createRes.body.data.alert.severity, 'High');

  // Add a human investigation note before re-scoring
  const noteRes = await request(app)
    .post(`/api/investigations/${txId}/logs`)
    .set('Authorization', `Bearer ${analystToken}`)
    .send({
      actionType: 'Note',
      decision: 'Pending',
      notes: 'Analyst reached out to customer to confirm Berlin transfer.',
    });
  assert.equal(noteRes.status, 201);

  // Admin updates amount down slightly but keeps High Risk: removes HIGH_AMOUNT (+30) only?
  // Wait: 75 - 30 = 45 (Medium). To test High -> different High first, remove NEW_DEVICE (use known device) -> 75 - 15 = 60 (High)
  const rescoreHighRes = await request(app)
    .put(`/api/transactions/${txId}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      deviceId: 'DEV-IPHONE-101',
    });

  assert.equal(rescoreHighRes.status, 200);
  assert.equal(rescoreHighRes.body.data.transaction.riskScore, 60);
  assert.equal(rescoreHighRes.body.data.transaction.riskLevel, 'High');
  assert.equal(String(rescoreHighRes.body.data.alert._id), String(initialAlertId));
  assert.equal(rescoreHighRes.body.data.alert.riskScore, 60);
  assert.equal(rescoreHighRes.body.data.alert.severity, 'High');
  assert.ok(
    !rescoreHighRes.body.data.alert.reasons.some((r) => r.includes('New Device Detected')),
    'Updated alert reasons should no longer list New Device Detected'
  );

  // Now update location to known 'New York, US' and amount to 200 -> only Unusual Time (+10) => Low Risk!
  const rescoreLowRes = await request(app)
    .put(`/api/transactions/${txId}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      amount: 200,
      location: 'New York, US',
    });

  assert.equal(rescoreLowRes.status, 200);
  assert.equal(rescoreLowRes.body.data.transaction.riskScore, 10);
  assert.equal(rescoreLowRes.body.data.transaction.riskLevel, 'Low');
  assert.equal(rescoreLowRes.body.data.transaction.status, 'Approved');
  assert.equal(rescoreLowRes.body.data.alert.severity, 'Low');
  assert.equal(rescoreLowRes.body.data.alert.riskScore, 10);
  assert.equal(rescoreLowRes.body.data.alert.status, 'Resolved');
  assert.ok(rescoreLowRes.body.data.alert.resolvedAt);

  // Confirm no duplicate alerts and human investigation history is preserved + system logs appended
  const alertCount = await Alert.countDocuments({ transaction: txId });
  assert.equal(alertCount, 1);

  // Also test Medium Risk drop via PUT + POST /:id/analyze -> severity becomes Medium, stays Resolved
  await request(app)
    .put(`/api/transactions/${txId}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ location: 'London, UK' }); // +20 New Location + +10 Unusual Time = 30 (Medium)

  const analyzeMedRes = await request(app)
    .post(`/api/transactions/${txId}/analyze`)
    .set('Authorization', `Bearer ${analystToken}`);

  assert.equal(analyzeMedRes.status, 200);
  assert.equal(analyzeMedRes.body.data.transaction.riskLevel, 'Medium');
  assert.equal(analyzeMedRes.body.data.transaction.riskScore, 30);
  assert.equal(analyzeMedRes.body.data.alert.severity, 'Medium');
  assert.equal(analyzeMedRes.body.data.alert.riskScore, 30);
  assert.equal(analyzeMedRes.body.data.alert.status, 'Resolved');

  // Escalating back to High Risk reopens the Resolved alert while preserving investigation history
  const reopenHighRes = await request(app)
    .put(`/api/transactions/${txId}`)
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ amount: 6500 }); // +30 + 20 + 10 = 60 (High)

  assert.equal(reopenHighRes.status, 200);
  assert.equal(reopenHighRes.body.data.transaction.riskLevel, 'High');
  assert.equal(reopenHighRes.body.data.alert.severity, 'High');
  assert.equal(reopenHighRes.body.data.alert.status, 'Open');
  assert.equal(reopenHighRes.body.data.alert.resolvedAt, null);

  const logs = await InvestigationLog.find({ transaction: txId }).sort({ createdAt: 1 }).lean();
  assert.ok(logs.some((l) => l.notes.includes('Analyst reached out to customer')));
  assert.ok(logs.some((l) => l.actionType === 'System' && l.newStatus === 'Resolved'));
  assert.ok(logs.some((l) => l.actionType === 'System' && l.newStatus === 'Open'));
});

test('Issue 3: Dashboard dailyActivity returns the latest 30 days rather than the oldest 30 days', async () => {
  // Insert 35 distinct daily transactions across a clear future-isolated range (or 35 consecutive days ending today)
  const today = new Date();
  const bulk = [];
  const expectedDates = [];

  for (let daysAgo = 39; daysAgo >= 0; daysAgo -= 1) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - daysAgo, 12, 0, 0));
    const dateKey = d.toISOString().slice(0, 10);
    expectedDates.push(dateKey);
    bulk.push({
      transactionId: `TXN-DAILY-${daysAgo}`,
      customerId: 'CUST-DAILY-TEST',
      amount: 50,
      transactionType: 'Purchase',
      location: 'Austin, US',
      deviceId: 'DEV-DAILY-1',
      timestamp: d,
      riskScore: 0,
      riskLevel: 'Low',
      status: 'Approved',
    });
  }

  await Transaction.insertMany(bulk);

  const dashRes = await request(app)
    .get('/api/analytics/dashboard')
    .set('Authorization', `Bearer ${adminToken}`);

  assert.equal(dashRes.status, 200);
  const returnedDates = dashRes.body.data.dailyActivity.map((d) => d.date);
  assert.equal(returnedDates.length, 30);

  const latest30Expected = expectedDates.slice(-30);
  assert.deepEqual(returnedDates, latest30Expected);
});

test('Issue 4: Production environment blocks default demo credentials while allowing real admins', async () => {
  const realAdmin = await User.create({
    name: 'Real Production Admin',
    email: 'security.lead@company.example',
    password: 'ProdStrongPassword#2026',
    role: 'admin',
    department: 'Security Operations Center',
    isDemo: false,
  });

  const prevEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';

    const demoAdminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@fraudshield.io', password: 'Admin@1234' });
    assert.equal(demoAdminLogin.status, 403);
    assert.equal(demoAdminLogin.body.token, undefined);

    const demoAnalystLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'analyst@fraudshield.io', password: 'Analyst@1234' });
    assert.equal(demoAnalystLogin.status, 403);
    assert.equal(demoAnalystLogin.body.token, undefined);

    const realAdminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: realAdmin.email, password: 'ProdStrongPassword#2026' });
    assert.equal(realAdminLogin.status, 200);
    assert.ok(realAdminLogin.body.token);
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});
