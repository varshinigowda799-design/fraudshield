const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

process.env.JWT_SECRET = 'test_jwt_secret_for_fraudshield_suite';
process.env.NODE_ENV = 'test';

const app = require('../src/app');
const Transaction = require('../src/models/Transaction');
const Alert = require('../src/models/Alert');
const { ensureAlertForHighRiskTransaction } = require('../src/services/fraudDetectionService');
const { seedDatabase } = require('../src/seed/seedData');

let mongoServer;
let adminToken;
let analystToken;

test.before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri('fraudshield_test'));
  await seedDatabase({ silent: true });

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
