const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

process.env.JWT_SECRET = 'test_jwt_secret_for_fraudshield_security_suite_2026';
process.env.NODE_ENV = 'test';
process.env.LOGIN_RATE_LIMIT_MAX = '4';
process.env.REGISTER_RATE_LIMIT_MAX = '3';
process.env.PASSWORD_RESET_RATE_LIMIT_MAX = '5';

const app = require('../src/app');
const User = require('../src/models/User');
const Transaction = require('../src/models/Transaction');
const Alert = require('../src/models/Alert');
const { validateEnv } = require('../src/config/envValidator');
const { escapeCsvValue, buildTransactionsCsv } = require('../src/services/exportService');
const { setEmailTransportOverride } = require('../src/services/emailService');
const { syncAlertForTransaction } = require('../src/services/fraudDetectionService');
const { seedDemoData } = require('../src/seed/seedData');

let mongoServer;
let adminToken;
let analystToken;
const sentEmails = [];

test.before(async () => {
  setEmailTransportOverride({
    sendMail: async (mail) => {
      sentEmails.push(mail);
      return { messageId: `mock-${sentEmails.length}` };
    },
  });

  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri('fraudshield_security_test'));
  await seedDemoData({ silent: true });

  const adminLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'admin@fraudshield.io', password: 'Admin@1234' });
  adminToken = adminLogin.body.token;

  const analystLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'analyst@fraudshield.io', password: 'Analyst@1234' });
  analystToken = analystLogin.body.token;
});

test.after(async () => {
  setEmailTransportOverride(null);
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

test('validateEnv rejects missing or weak production environment variables', () => {
  const weakResult = validateEnv({
    NODE_ENV: 'production',
    JWT_SECRET: 'short',
    MONGO_URI: 'invalid-uri',
    CLIENT_URL: '*',
    USE_IN_MEMORY_DB: 'true',
  });
  assert.equal(weakResult.valid, false);
  assert.ok(weakResult.errors.length >= 4);

  const validResult = validateEnv({
    NODE_ENV: 'production',
    JWT_SECRET: 'a_very_strong_random_production_secret_key_over_32_chars',
    MONGO_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/fraudshield',
    CLIENT_URL: 'https://fraudshield.vercel.app',
    USE_IN_MEMORY_DB: 'false',
  });
  assert.equal(validResult.valid, true);
});

test('Invalid JWT and expired JWT are rejected with 401', async () => {
  const badRes = await request(app)
    .get('/api/auth/me')
    .set('Authorization', 'Bearer not.a.valid.jwt');
  assert.equal(badRes.status, 401);

  const expiredToken = jwt.sign(
    { id: new mongoose.Types.ObjectId().toString(), role: 'analyst' },
    process.env.JWT_SECRET,
    { expiresIn: -10 }
  );
  const expRes = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${expiredToken}`);
  assert.equal(expRes.status, 401);
});

test('Production error handler hides internal stack traces', async () => {
  const prevEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    const res = await request(app).get('/api/does-not-exist');
    assert.equal(res.status, 404);
    assert.equal(res.body.stack, undefined);
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});

test('Password reset handles token expiry, hashed storage, and prevents token reuse', async () => {
  sentEmails.length = 0;
  const user = await User.create({
    name: 'Reset Test Analyst',
    email: 'reset.test@fraudshield.io',
    password: 'OldPassword@123',
    role: 'analyst',
  });

  // Non-existent email returns same generic 200 (no account enumeration)
  const unknownRes = await request(app)
    .post('/api/auth/forgot-password')
    .send({ email: 'nobody@fraudshield.io' });
  assert.equal(unknownRes.status, 200);

  // Real user triggers mock email
  const forgotRes = await request(app)
    .post('/api/auth/forgot-password')
    .send({ email: user.email });
  assert.equal(forgotRes.status, 200);
  assert.equal(sentEmails.length, 1);

  const match = sentEmails[0].text.match(/token=([a-f0-9]+)/);
  assert.ok(match, 'Reset email should contain a hex token');
  const rawToken = match[1];

  // Raw token is NOT stored in MongoDB — only SHA-256 hash
  const stored = await User.findById(user._id).select('+passwordResetTokenHash +passwordResetExpiresAt');
  assert.notEqual(stored.passwordResetTokenHash, rawToken);
  assert.equal(
    stored.passwordResetTokenHash,
    crypto.createHash('sha256').update(rawToken).digest('hex')
  );

  // Expired token rejected
  stored.passwordResetExpiresAt = new Date(Date.now() - 60 * 1000);
  await stored.save({ validateBeforeSave: false });
  const expiredRes = await request(app)
    .post('/api/auth/reset-password')
    .send({ token: rawToken, password: 'NewPassword@456' });
  assert.equal(expiredRes.status, 400);

  // Restore valid expiry -> reset succeeds
  stored.passwordResetExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
  await stored.save({ validateBeforeSave: false });
  const resetRes = await request(app)
    .post('/api/auth/reset-password')
    .send({ token: rawToken, password: 'NewPassword@456' });
  assert.equal(resetRes.status, 200);

  // Reuse of same token is rejected
  const reuseRes = await request(app)
    .post('/api/auth/reset-password')
    .send({ token: rawToken, password: 'AnotherPassword@789' });
  assert.equal(reuseRes.status, 400);
});

test('High-risk transaction sends email notification once and prevents duplicate alert emails', async () => {
  sentEmails.length = 0;

  const res = await request(app)
    .post('/api/transactions')
    .set('Authorization', `Bearer ${analystToken}`)
    .send({
      customerId: 'CUST-1001',
      amount: 8500,
      transactionType: 'Transfer',
      location: 'Tokyo, JP',
      deviceId: 'DEV-EMAIL-TEST',
      timestamp: '2026-12-17T02:00:00.000Z',
    });

  assert.equal(res.status, 201);
  assert.equal(res.body.data.alertCreated, true);
  assert.equal(sentEmails.length, 1);

  const savedAlert = await Alert.findById(res.body.data.alert._id);
  assert.equal(savedAlert.emailNotificationSent, true);
  assert.equal(savedAlert.emailNotificationStatus, 'sent');

  // Re-running sync does NOT send a duplicate email
  await syncAlertForTransaction(res.body.data.transaction);
  assert.equal(sentEmails.length, 1);
});

test('Report export rejects unauthorized requests and escapes CSV formula injection', async () => {
  const unauthCsv = await request(app).get('/api/transactions/export/csv');
  assert.equal(unauthCsv.status, 401);

  assert.equal(escapeCsvValue('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(escapeCsvValue('+1+1'), '"\'+1+1"');
  assert.equal(escapeCsvValue('-SUM(A1:A2)'), '"\'-SUM(A1:A2)"');
  assert.equal(escapeCsvValue('@SUM(A1)'), '"\'@SUM(A1)"');

  const csv = buildTransactionsCsv([
    {
      transactionId: 'TXN-CSV-1',
      amount: 500,
      transactionType: 'Transfer',
      riskScore: 70,
      riskLevel: 'High',
      status: 'Flagged',
      location: '=HYPERLINK("http://evil.example")',
      triggeredRules: [{ ruleName: 'High Amount', points: 30 }],
      timestamp: new Date('2026-12-17T10:00:00.000Z'),
    },
  ]);
  assert.ok(csv.includes('"\'=HYPERLINK(""http://evil.example"")"'));

  const authCsv = await request(app)
    .get('/api/transactions/export/csv')
    .set('Authorization', `Bearer ${analystToken}`);
  assert.equal(authCsv.status, 200);
  assert.ok(authCsv.headers['content-type'].includes('text/csv'));

  const tx = await Transaction.findOne({ transactionId: 'TXN-FS-1016' });
  const unauthPdf = await request(app).get(`/api/investigations/${tx._id}/export/pdf`);
  assert.equal(unauthPdf.status, 401);

  const authPdf = await request(app)
    .get(`/api/investigations/${tx._id}/export/pdf`)
    .set('Authorization', `Bearer ${analystToken}`);
  assert.equal(authPdf.status, 200);
  assert.ok(authPdf.headers['content-type'].includes('application/pdf'));
});

test('Analyst cannot modify own role via PATCH /api/auth/users/:id/role', async () => {
  const meRes = await request(app)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${analystToken}`);
  const analystId = meRes.body.user.id;

  const selfPromote = await request(app)
    .patch(`/api/auth/users/${analystId}/role`)
    .set('Authorization', `Bearer ${analystToken}`)
    .send({ role: 'admin' });
  assert.equal(selfPromote.status, 403);
});

test('Rate limiting returns HTTP 429 on excessive login and registration requests', async () => {
  // We already made 2 login requests in before(); max is 4
  await request(app).post('/api/auth/login').send({ email: 'a@b.com', password: 'wrong' });
  await request(app).post('/api/auth/login').send({ email: 'a@b.com', password: 'wrong' });
  const limitedLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: 'a@b.com', password: 'wrong' });
  assert.equal(limitedLogin.status, 429);

  // Register limiter max is 3
  for (let i = 0; i < 3; i += 1) {
    await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Rate Limit User',
        email: `ratelimit${i}@example.com`,
        password: 'Password@123',
      });
  }
  const limitedReg = await request(app)
    .post('/api/auth/register')
    .send({
      name: 'Rate Limit User',
      email: 'ratelimit99@example.com',
      password: 'Password@123',
    });
  assert.equal(limitedReg.status, 429);
});
