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
const { createProductionAdmin } = require('../src/seed/createAdmin');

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

test('Feature 1 (API): Geo-velocity detects impossible travel across coordinates and surfaces in Investigation API', async () => {
  const firstRes = await request(app)
    .post('/api/transactions')
    .set('Authorization', `Bearer ${analystToken}`)
    .send({
      customerId: 'CUST-GEO-API',
      amount: 150,
      transactionType: 'Purchase',
      location: 'New York, US',
      latitude: 40.7128,
      longitude: -74.006,
      deviceId: 'DEV-GEO-1',
      timestamp: '2026-12-17T12:00:00.000Z',
    });

  assert.equal(firstRes.status, 201);
  assert.equal(firstRes.body.data.transaction.riskLevel, 'Low');

  // 20 minutes later in Tokyo (~10,850 km -> ~32,550 km/h) -> IMPOSSIBLE_TRAVEL (+35) + NEW_LOCATION (+20) + HIGH_AMOUNT? (150 < 2500 -> no) => 55 Medium
  // With amount 3000 -> +30 => 85 High Risk!
  const secondRes = await request(app)
    .post('/api/transactions')
    .set('Authorization', `Bearer ${analystToken}`)
    .send({
      customerId: 'CUST-GEO-API',
      amount: 3000,
      transactionType: 'Transfer',
      location: 'Tokyo, JP',
      latitude: 35.6762,
      longitude: 139.6503,
      deviceId: 'DEV-GEO-1',
      timestamp: '2026-12-17T12:20:00.000Z',
    });

  assert.equal(secondRes.status, 201);
  const { transaction, alertCreated } = secondRes.body.data;
  assert.equal(transaction.riskLevel, 'High');
  assert.equal(alertCreated, true);
  assert.ok(transaction.triggeredRules.some((r) => r.ruleCode === 'IMPOSSIBLE_TRAVEL'));

  const invRes = await request(app)
    .get(`/api/investigations/${transaction._id}`)
    .set('Authorization', `Bearer ${analystToken}`);
  assert.equal(invRes.status, 200);
  assert.equal(invRes.body.data.transaction.latitude, 35.6762);
  assert.equal(invRes.body.data.transaction.longitude, 139.6503);
  assert.ok(invRes.body.data.networkContext);
});

test('Deployment readiness: / and /api/health report healthy database and normalized CORS blocks unknown origins with 403', async () => {
  const rootRes = await request(app).get('/');
  assert.equal(rootRes.status, 200);
  assert.equal(rootRes.body.success, true);

  const healthRes = await request(app).get('/api/health');
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.body.database, 'connected');

  const blockedCorsRes = await request(app)
    .get('/api/health')
    .set('Origin', 'https://untrusted-origin.example');
  assert.equal(blockedCorsRes.status, 403);
});

test('Feature 2 (API): Shared device and shared public IP detection works without false fraud on public IPs', async () => {
  // Account 1 uses DEV-CLUSTER-7 and public IP 198.51.100.222
  const acc1 = await request(app)
    .post('/api/transactions')
    .set('Authorization', `Bearer ${analystToken}`)
    .send({
      customerId: 'CUST-SHARE-1',
      amount: 100,
      transactionType: 'Purchase',
      location: 'Seattle, US',
      deviceId: 'DEV-CLUSTER-7',
      ipAddress: '198.51.100.222',
      timestamp: '2026-12-17T14:00:00.000Z',
    });
  assert.equal(acc1.status, 201);

  // Account 2 uses its own device on the SAME public IP -> low-weight SHARED_IP (+10), Approved, NO alert
  const acc2 = await request(app)
    .post('/api/transactions')
    .set('Authorization', `Bearer ${analystToken}`)
    .send({
      customerId: 'CUST-SHARE-2',
      amount: 110,
      transactionType: 'Purchase',
      location: 'Seattle, US',
      deviceId: 'DEV-OWN-2',
      ipAddress: '198.51.100.222',
      timestamp: '2026-12-17T14:15:00.000Z',
    });
  assert.equal(acc2.status, 201);
  assert.equal(acc2.body.data.transaction.riskLevel, 'Low');
  assert.equal(acc2.body.data.transaction.status, 'Approved');
  assert.equal(acc2.body.data.alertCreated, false);
  assert.ok(acc2.body.data.transaction.triggeredRules.some((r) => r.ruleCode === 'SHARED_IP'));

  // Account 3 shares BOTH device DEV-CLUSTER-7 (+25) and burst IP 198.51.100.222 (+20) -> Medium Risk (45)
  const acc3 = await request(app)
    .post('/api/transactions')
    .set('Authorization', `Bearer ${analystToken}`)
    .send({
      customerId: 'CUST-SHARE-3',
      amount: 125,
      transactionType: 'Transfer',
      location: 'Seattle, US',
      deviceId: 'DEV-CLUSTER-7',
      ipAddress: '198.51.100.222',
      timestamp: '2026-12-17T14:30:00.000Z',
    });
  assert.equal(acc3.status, 201);
  assert.equal(acc3.body.data.transaction.riskScore, 45);
  assert.equal(acc3.body.data.transaction.riskLevel, 'Medium');
  assert.ok(acc3.body.data.transaction.triggeredRules.some((r) => r.ruleCode === 'SHARED_DEVICE'));
  assert.ok(acc3.body.data.transaction.triggeredRules.some((r) => r.ruleCode === 'SHARED_IP'));

  // Verify investigation endpoint returns shared accounts in networkContext
  const invRes = await request(app)
    .get(`/api/investigations/${acc3.body.data.transaction._id}`)
    .set('Authorization', `Bearer ${analystToken}`);
  assert.equal(invRes.status, 200);
  assert.ok(invRes.body.data.networkContext.sharedDeviceAccounts.includes('CUST-SHARE-1'));
  assert.ok(invRes.body.data.networkContext.sharedIpAccounts.includes('CUST-SHARE-1'));
  assert.ok(invRes.body.data.networkContext.sharedIpAccounts.includes('CUST-SHARE-2'));
});

test('createProductionAdmin creates real admin and rejects default demo credentials', async () => {
  await assert.rejects(
    () =>
      createProductionAdmin({
        name: 'Bad Demo',
        email: 'admin@fraudshield.io',
        password: 'Admin@1234',
      }),
    /demo credentials/i
  );

  const created = await createProductionAdmin({
    name: 'Cloud Deploy Admin',
    email: 'deploy.admin@company.example',
    password: 'CloudDeploy#Admin2026',
  });

  assert.equal(created.role, 'admin');
  assert.equal(created.isDemo, false);
});

test('Geo-velocity looks beyond 200 non-geolocated records to find prior geolocated transaction in window', async () => {
  const baseMs = new Date('2026-12-17T08:00:00.000Z').getTime();

  // 1) Initial geolocated transaction in New York 1 hour earlier
  await Transaction.create({
    transactionId: 'TXN-GEO-DEEP-0',
    customerId: 'CUST-GEO-DEEP',
    amount: 100,
    transactionType: 'Purchase',
    location: 'New York, US',
    latitude: 40.7128,
    longitude: -74.006,
    deviceId: 'DEV-DEEP-1',
    timestamp: new Date(baseMs),
    riskScore: 0,
    riskLevel: 'Low',
    status: 'Approved',
  });

  // 2) Insert 210 non-geolocated transactions within the next 30 minutes
  const nonGeoBulk = [];
  for (let i = 1; i <= 210; i += 1) {
    nonGeoBulk.push({
      transactionId: `TXN-GEO-DEEP-${i}`,
      customerId: 'CUST-GEO-DEEP',
      amount: 100,
      transactionType: 'Purchase',
      location: 'New York, US',
      latitude: null,
      longitude: null,
      deviceId: 'DEV-DEEP-1',
      timestamp: new Date(baseMs + i * 8000),
      riskScore: 0,
      riskLevel: 'Low',
      status: 'Approved',
    });
  }
  await Transaction.insertMany(nonGeoBulk);

  // 3) Submit Tokyo transaction 45 minutes after NY -> must STILL find TXN-GEO-DEEP-0 beyond the 200-record mark
  const tokyoRes = await request(app)
    .post('/api/transactions')
    .set('Authorization', `Bearer ${analystToken}`)
    .send({
      customerId: 'CUST-GEO-DEEP',
      amount: 120,
      transactionType: 'Purchase',
      location: 'Tokyo, JP',
      latitude: 35.6762,
      longitude: 139.6503,
      deviceId: 'DEV-DEEP-1',
      timestamp: new Date(baseMs + 45 * 60 * 1000).toISOString(),
    });

  assert.equal(tokyoRes.status, 201);
  const geoRule = tokyoRes.body.data.transaction.triggeredRules.find(
    (r) => r.ruleCode === 'IMPOSSIBLE_TRAVEL'
  );
  assert.ok(geoRule, 'Should detect impossible travel even after 210 intermediate non-geo transactions');
  assert.equal(geoRule.details.previousTransactionId, 'TXN-GEO-DEEP-0');
});

test('Admin Fraud Rule Settings: RBAC, validation, persistence, disabled rules, Timeline, Network Graph & Rule Analytics', async () => {
  // 1. Analyst cannot modify settings (403)
  const analystUpdate = await request(app)
    .put('/api/settings')
    .set('Authorization', `Bearer ${analystToken}`)
    .send({ impossibleTravel: { maxSpeedKmh: 500 } });
  assert.equal(analystUpdate.status, 403);

  // 2. Invalid configuration rejected with 400
  const invalidUpdate = await request(app)
    .put('/api/settings')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      impossibleTravel: { maxSpeedKmh: 10 }, // min is 50
      sharedIp: { points: 80 }, // max is 29
    });
  assert.equal(invalidUpdate.status, 400);

  // 3. Admin updates settings and disables IMPOSSIBLE_TRAVEL & sets sharedDevice minDistinctAccounts = 3
  const validUpdate = await request(app)
    .put('/api/settings')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      impossibleTravel: { enabled: false, maxSpeedKmh: 750, points: 40 },
      sharedDevice: { enabled: true, points: 30, minDistinctAccounts: 3 },
    });
  assert.equal(validUpdate.status, 200);
  assert.equal(validUpdate.body.data.impossibleTravel.enabled, false);
  assert.equal(validUpdate.body.data.sharedDevice.minDistinctAccounts, 3);

  // Verify persistence via GET /api/settings (simulates server reload reading from MongoDB)
  const getSettingsRes = await request(app)
    .get('/api/settings')
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(getSettingsRes.status, 200);
  assert.equal(getSettingsRes.body.data.impossibleTravel.enabled, false);
  assert.equal(getSettingsRes.body.runtimeConfig.rules.IMPOSSIBLE_TRAVEL.enabled, false);
  assert.equal(getSettingsRes.body.runtimeConfig.rules.SHARED_DEVICE.minDistinctAccounts, 3);

  // 4. With IMPOSSIBLE_TRAVEL disabled, NY -> Tokyo in 15 min must NOT trigger IMPOSSIBLE_TRAVEL
  await request(app)
    .post('/api/transactions')
    .set('Authorization', `Bearer ${analystToken}`)
    .send({
      customerId: 'CUST-SET-TEST',
      amount: 100,
      transactionType: 'Purchase',
      location: 'New York, US',
      latitude: 40.7128,
      longitude: -74.006,
      deviceId: 'DEV-SET-1',
      timestamp: '2026-12-17T16:00:00.000Z',
    });

  const disabledTravelRes = await request(app)
    .post('/api/transactions')
    .set('Authorization', `Bearer ${analystToken}`)
    .send({
      customerId: 'CUST-SET-TEST',
      amount: 120,
      transactionType: 'Purchase',
      location: 'Tokyo, JP',
      latitude: 35.6762,
      longitude: 139.6503,
      deviceId: 'DEV-SET-1',
      timestamp: '2026-12-17T16:15:00.000Z',
    });

  assert.equal(disabledTravelRes.status, 201);
  assert.ok(
    !disabledTravelRes.body.data.transaction.triggeredRules.some(
      (r) => r.ruleCode === 'IMPOSSIBLE_TRAVEL'
    )
  );

  // Reset settings back to defaults via POST /api/settings/reset
  const resetRes = await request(app)
    .post('/api/settings/reset')
    .set('Authorization', `Bearer ${adminToken}`);
  assert.equal(resetRes.status, 200);
  assert.equal(resetRes.body.data.impossibleTravel.enabled, true);

  // 5. Verify GET /api/transactions/:id & GET /api/investigations/:id include sharingTimeline & networkGraph
  const sharedTx = await Transaction.findOne({ customerId: 'CUST-SHARE-3' });
  const txDetailRes = await request(app)
    .get(`/api/transactions/${sharedTx._id}`)
    .set('Authorization', `Bearer ${analystToken}`);
  assert.equal(txDetailRes.status, 200);
  assert.ok(txDetailRes.body.data.sharingTimeline);
  assert.ok(txDetailRes.body.data.sharingTimeline.distinctAccountCount >= 2);
  assert.ok(txDetailRes.body.data.networkGraph.nodes.length >= 4);
  assert.ok(txDetailRes.body.data.networkGraph.edges.length >= 3);

  const invDetailRes = await request(app)
    .get(`/api/investigations/${sharedTx._id}`)
    .set('Authorization', `Bearer ${analystToken}`);
  assert.equal(invDetailRes.status, 200);
  assert.ok(invDetailRes.body.data.sharingTimeline);
  assert.ok(invDetailRes.body.data.networkGraph);

  // 6. Verify Analytics overview includes ruleTriggers, ruleSummary, rulePerformanceOverTime & outcomeSummary
  const analyticsRes = await request(app)
    .get('/api/analytics/overview?range=all')
    .set('Authorization', `Bearer ${analystToken}`);
  assert.equal(analyticsRes.status, 200);
  const { ruleTriggers, ruleSummary, rulePerformanceOverTime, outcomeSummary } =
    analyticsRes.body.data;
  assert.ok(Array.isArray(ruleTriggers) && ruleTriggers.length === 8);
  assert.ok(ruleSummary.impossibleTravelCount >= 2);
  assert.ok(ruleSummary.sharedDeviceCount >= 1);
  assert.ok(ruleSummary.sharedIpCount >= 2);
  assert.ok(Array.isArray(rulePerformanceOverTime) && rulePerformanceOverTime.length >= 1);
  assert.ok(typeof outcomeSummary.totalAlerts === 'number');
  assert.ok(typeof outcomeSummary.confirmedFraudTransactions === 'number');
  assert.ok(typeof outcomeSummary.falsePositiveOutcomes === 'number');
});
