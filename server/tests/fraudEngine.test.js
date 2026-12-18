const test = require('node:test');
const assert = require('node:assert/strict');
const {
  evaluateRulesAgainstHistory,
  classifyRiskLevel,
} = require('../src/services/fraudDetectionService');

test('classifyRiskLevel maps 0-29 Low, 30-59 Medium, 60-100 High', () => {
  assert.equal(classifyRiskLevel(0), 'Low');
  assert.equal(classifyRiskLevel(29), 'Low');
  assert.equal(classifyRiskLevel(30), 'Medium');
  assert.equal(classifyRiskLevel(59), 'Medium');
  assert.equal(classifyRiskLevel(60), 'High');
  assert.equal(classifyRiskLevel(100), 'High');
});

test('does not treat missing customer history as proof of fraud', () => {
  const result = evaluateRulesAgainstHistory(
    {
      customerId: 'CUST-NEW',
      amount: 350,
      location: 'Berlin, DE',
      deviceId: 'DEV-001',
      timestamp: '2026-12-10T14:00:00.000Z',
    },
    []
  );

  assert.equal(result.riskScore, 0);
  assert.equal(result.riskLevel, 'Low');
  assert.equal(result.recommendedStatus, 'Approved');
  assert.equal(result.triggeredRules.length, 0);
});

test('triggers all 5 rules and caps maximum score at 100', () => {
  const baseTime = new Date('2026-12-10T02:30:00.000Z').getTime();
  const priorHistory = [
    {
      amount: 100,
      deviceId: 'DEV-KNOWN',
      location: 'New York, US',
      timestamp: new Date(baseTime - 2 * 60 * 1000),
    },
    {
      amount: 120,
      deviceId: 'DEV-KNOWN',
      location: 'New York, US',
      timestamp: new Date(baseTime - 4 * 60 * 1000),
    },
    {
      amount: 110,
      deviceId: 'DEV-KNOWN',
      location: 'New York, US',
      timestamp: new Date(baseTime - 6 * 60 * 1000),
    },
  ];

  const result = evaluateRulesAgainstHistory(
    {
      customerId: 'CUST-TEST',
      amount: 5000, // +30
      deviceId: 'DEV-NEW', // +15
      location: 'Bucharest, RO', // +20
      timestamp: new Date(baseTime), // +10 unusual hour + +25 rapid tx = 100
    },
    priorHistory
  );

  assert.equal(result.riskScore, 100);
  assert.equal(result.riskLevel, 'High');
  // Never automatically Confirmed Fraud
  assert.equal(result.recommendedStatus, 'Flagged');
  assert.equal(result.triggeredRules.length, 5);
});

test('triggers medium risk when only new location (+20) and unusual time (+10) match', () => {
  const priorHistory = [
    {
      amount: 200,
      deviceId: 'DEV-KNOWN',
      location: 'London, UK',
      timestamp: new Date('2026-12-01T12:00:00.000Z'),
    },
  ];

  const result = evaluateRulesAgainstHistory(
    {
      customerId: 'CUST-MED',
      amount: 210,
      deviceId: 'DEV-KNOWN',
      location: 'Paris, FR',
      timestamp: new Date('2026-12-10T03:15:00.000Z'),
    },
    priorHistory
  );

  assert.equal(result.riskScore, 30);
  assert.equal(result.riskLevel, 'Medium');
  assert.equal(result.recommendedStatus, 'Under Review');
  assert.deepEqual(
    result.triggeredRules.map((r) => r.ruleCode),
    ['NEW_LOCATION', 'UNUSUAL_TIME']
  );
});
