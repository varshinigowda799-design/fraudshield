const test = require('node:test');
const assert = require('node:assert/strict');
const {
  calculateHaversineDistanceKm,
  evaluateRulesAgainstHistory,
  classifyRiskLevel,
} = require('../src/services/fraudDetectionService');
const fraudConfig = require('../src/config/fraudConfig');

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

test('Haversine distance calculates accurate great-circle distance and handles normal travel', () => {
  const nyToLondonKm = calculateHaversineDistanceKm(40.7128, -74.006, 51.5074, -0.1278);
  assert.ok(nyToLondonKm > 5500 && nyToLondonKm < 5650);

  const baseTime = new Date('2026-12-10T10:00:00.000Z').getTime();
  const result = evaluateRulesAgainstHistory(
    {
      customerId: 'CUST-GEO-OK',
      amount: 200,
      deviceId: 'DEV-KNOWN',
      location: 'London, UK',
      latitude: 51.5074,
      longitude: -0.1278,
      timestamp: new Date(baseTime + 10 * 60 * 60 * 1000), // 10 hours later (~557 km/h <= 900)
    },
    [
      {
        amount: 190,
        deviceId: 'DEV-KNOWN',
        location: 'New York, US',
        latitude: 40.7128,
        longitude: -74.006,
        timestamp: new Date(baseTime),
      },
    ]
  );

  assert.ok(!result.triggeredRules.some((r) => r.ruleCode === 'IMPOSSIBLE_TRAVEL'));
});

test('detects impossible travel via Haversine and handles simultaneous timestamps safely', () => {
  const baseTime = new Date('2026-12-10T14:00:00.000Z').getTime();
  const result = evaluateRulesAgainstHistory(
    {
      customerId: 'CUST-GEO-BAD',
      amount: 200,
      deviceId: 'DEV-KNOWN',
      location: 'Tokyo, JP',
      latitude: 35.6762,
      longitude: 139.6503,
      timestamp: new Date(baseTime + 30 * 60 * 1000), // 30 minutes later (~21,700 km/h)
    },
    [
      {
        amount: 180,
        deviceId: 'DEV-KNOWN',
        location: 'New York, US',
        latitude: 40.7128,
        longitude: -74.006,
        timestamp: new Date(baseTime),
      },
    ]
  );

  const geoRule = result.triggeredRules.find((r) => r.ruleCode === 'IMPOSSIBLE_TRAVEL');
  assert.ok(geoRule);
  assert.equal(geoRule.points, 35);
  assert.ok(geoRule.details.distanceKm > 10000);
  assert.ok(geoRule.details.speedKmh > 900);

  // Simultaneous timestamp (elapsedMs = 0) should not produce NaN or Infinity strings
  const zeroDiff = evaluateRulesAgainstHistory(
    {
      customerId: 'CUST-GEO-ZERO',
      amount: 200,
      deviceId: 'DEV-KNOWN',
      location: 'Tokyo, JP',
      latitude: 35.6762,
      longitude: 139.6503,
      timestamp: new Date(baseTime),
    },
    [
      {
        amount: 180,
        deviceId: 'DEV-KNOWN',
        location: 'New York, US',
        latitude: 40.7128,
        longitude: -74.006,
        timestamp: new Date(baseTime),
      },
    ]
  );
  const zeroRule = zeroDiff.triggeredRules.find((r) => r.ruleCode === 'IMPOSSIBLE_TRAVEL');
  assert.ok(zeroRule);
  assert.ok(zeroRule.description.includes('instantaneous'));
});

test('handles missing coordinates safely without crashing or false geo-velocity triggers', () => {
  const baseTime = new Date('2026-12-10T14:00:00.000Z').getTime();
  const result = evaluateRulesAgainstHistory(
    {
      customerId: 'CUST-NO-COORDS',
      amount: 150,
      deviceId: 'DEV-KNOWN',
      location: 'New York, US',
      latitude: null,
      longitude: '',
      timestamp: new Date(baseTime + 5 * 60 * 1000),
    },
    [
      {
        amount: 140,
        deviceId: 'DEV-KNOWN',
        location: 'New York, US',
        latitude: 40.7128,
        longitude: -74.006,
        timestamp: new Date(baseTime),
      },
    ]
  );

  assert.equal(result.riskScore, 0);
  assert.equal(result.triggeredRules.length, 0);
});

test('detects shared devices and treats shared public IPs as low-weight non-fraud indicator', () => {
  const now = new Date('2026-12-10T15:00:00.000Z').getTime();

  // Shared public IP alone (1 other customer within 7 days) -> Low risk (10), Approved
  const publicIpOnly = evaluateRulesAgainstHistory(
    {
      customerId: 'CUST-IP-1',
      amount: 120,
      deviceId: 'DEV-UNIQUE-1',
      location: 'Chicago, US',
      ipAddress: '203.0.113.50',
      timestamp: new Date(now),
    },
    [],
    fraudConfig,
    {
      sharedDeviceTransactions: [],
      sharedIpTransactions: [
        {
          customerId: 'CUST-IP-OTHER',
          ipAddress: '203.0.113.50',
          timestamp: new Date(now - 2 * 60 * 60 * 1000),
        },
      ],
    }
  );

  assert.equal(publicIpOnly.riskScore, 10);
  assert.equal(publicIpOnly.riskLevel, 'Low');
  assert.equal(publicIpOnly.recommendedStatus, 'Approved');

  // Shared IP burst (2+ other accounts within 60 min) + Shared Device -> Medium/High risk
  const sharedDeviceAndBurstIp = evaluateRulesAgainstHistory(
    {
      customerId: 'CUST-RING-3',
      amount: 120,
      deviceId: 'DEV-SHARED-RING',
      location: 'Chicago, US',
      ipAddress: '203.0.113.99',
      timestamp: new Date(now),
    },
    [],
    fraudConfig,
    {
      sharedDeviceTransactions: [
        {
          customerId: 'CUST-RING-1',
          deviceId: 'DEV-SHARED-RING',
          timestamp: new Date(now - 20 * 60 * 1000),
        },
      ],
      sharedIpTransactions: [
        {
          customerId: 'CUST-RING-1',
          ipAddress: '203.0.113.99',
          timestamp: new Date(now - 10 * 60 * 1000),
        },
        {
          customerId: 'CUST-RING-2',
          ipAddress: '203.0.113.99',
          timestamp: new Date(now - 25 * 60 * 1000),
        },
      ],
    }
  );

  assert.equal(sharedDeviceAndBurstIp.riskScore, 45); // 25 shared device + 20 burst IP
  assert.equal(sharedDeviceAndBurstIp.riskLevel, 'Medium');
  assert.ok(sharedDeviceAndBurstIp.triggeredRules.some((r) => r.ruleCode === 'SHARED_DEVICE'));
  assert.ok(sharedDeviceAndBurstIp.triggeredRules.some((r) => r.ruleCode === 'SHARED_IP'));
});

test('Geo-velocity rejects invalid coordinates, invalid timestamps, and ignores transactions outside lookback window', () => {
  const baseTime = new Date('2026-12-10T14:00:00.000Z').getTime();

  // Invalid lat/lon (>90, >180, NaN) handled safely without crashing or triggering
  const invalidCoords = evaluateRulesAgainstHistory(
    {
      customerId: 'CUST-INV-GEO',
      amount: 100,
      deviceId: 'DEV-1',
      location: 'Unknown',
      latitude: 120,
      longitude: -220,
      timestamp: new Date(baseTime + 10 * 60 * 1000),
    },
    [
      {
        transactionId: 'TX-PRIOR-1',
        amount: 100,
        deviceId: 'DEV-1',
        location: 'New York, US',
        latitude: 40.7128,
        longitude: -74.006,
        timestamp: new Date(baseTime),
      },
    ]
  );
  assert.ok(!invalidCoords.triggeredRules.some((r) => r.ruleCode === 'IMPOSSIBLE_TRAVEL'));

  // Invalid timestamp handled safely without crashing or triggering time/geo rules
  const invalidTs = evaluateRulesAgainstHistory(
    {
      customerId: 'CUST-INV-TS',
      amount: 100,
      deviceId: 'DEV-1',
      location: 'Tokyo, JP',
      latitude: 35.6762,
      longitude: 139.6503,
      timestamp: 'not-a-valid-date',
    },
    [
      {
        transactionId: 'TX-PRIOR-2',
        amount: 100,
        deviceId: 'DEV-1',
        location: 'New York, US',
        latitude: 40.7128,
        longitude: -74.006,
        timestamp: new Date(baseTime),
      },
    ]
  );
  assert.ok(!invalidTs.triggeredRules.some((r) => r.ruleCode === 'IMPOSSIBLE_TRAVEL'));
  assert.ok(!invalidTs.triggeredRules.some((r) => r.ruleCode === 'UNUSUAL_TIME'));
  assert.ok(!invalidTs.triggeredRules.some((r) => r.ruleCode === 'RAPID_TRANSACTIONS'));

  // Outside configured 72h lookback window (80 hours ago) should NOT trigger impossible travel
  const outsideWindow = evaluateRulesAgainstHistory(
    {
      customerId: 'CUST-OLD-GEO',
      amount: 100,
      deviceId: 'DEV-1',
      location: 'Tokyo, JP',
      latitude: 35.6762,
      longitude: 139.6503,
      timestamp: new Date(baseTime + 80 * 60 * 60 * 1000),
    },
    [
      {
        transactionId: 'TX-PRIOR-OLD',
        amount: 100,
        deviceId: 'DEV-1',
        location: 'New York, US',
        latitude: 40.7128,
        longitude: -74.006,
        timestamp: new Date(baseTime),
      },
    ]
  );
  assert.ok(!outsideWindow.triggeredRules.some((r) => r.ruleCode === 'IMPOSSIBLE_TRAVEL'));
});

test('Shared entity rules handle missing deviceId, missing ipAddress, single-customer devices, and out-of-window activity safely', () => {
  const now = new Date('2026-12-10T15:00:00.000Z').getTime();

  // Missing deviceId and IP address -> no crash, no false shared trigger
  const missingEntity = evaluateRulesAgainstHistory(
    {
      customerId: 'CUST-MISS',
      amount: 100,
      deviceId: '',
      ipAddress: '',
      location: 'Boston, US',
      timestamp: new Date(now),
    },
    [],
    fraudConfig,
    {
      sharedDeviceTransactions: [{ customerId: 'CUST-OTHER', deviceId: '', timestamp: new Date(now) }],
      sharedIpTransactions: [{ customerId: 'CUST-OTHER', ipAddress: '', timestamp: new Date(now) }],
    }
  );
  assert.equal(missingEntity.riskScore, 0);
  assert.equal(missingEntity.triggeredRules.length, 0);

  // Same customer using same device/IP + out-of-window (>168h) activity from another customer -> 0 triggers
  const singleCustomerAndExpired = evaluateRulesAgainstHistory(
    {
      customerId: 'CUST-SOLO',
      amount: 100,
      deviceId: 'DEV-SOLO',
      ipAddress: '198.51.100.10',
      location: 'Boston, US',
      timestamp: new Date(now),
    },
    [],
    fraudConfig,
    {
      sharedDeviceTransactions: [
        { customerId: 'CUST-SOLO', deviceId: 'DEV-SOLO', timestamp: new Date(now - 1000) },
        { customerId: 'CUST-EXPIRED', deviceId: 'DEV-SOLO', timestamp: new Date(now - 200 * 60 * 60 * 1000) },
      ],
      sharedIpTransactions: [
        { customerId: 'CUST-SOLO', ipAddress: '198.51.100.10', timestamp: new Date(now - 1000) },
        { customerId: 'CUST-EXPIRED', ipAddress: '198.51.100.10', timestamp: new Date(now - 200 * 60 * 60 * 1000) },
      ],
    }
  );
  assert.equal(singleCustomerAndExpired.riskScore, 0);
  assert.equal(singleCustomerAndExpired.triggeredRules.length, 0);
});

test('buildRuntimeConfig clamps corrupted settings and disabled rules never trigger', () => {
  const customConfig = fraudConfig.buildRuntimeConfig({
    impossibleTravel: { enabled: false, points: 999, maxSpeedKmh: -10 },
    sharedDevice: { enabled: false, points: 50 },
    sharedIp: { enabled: false, points: 10 },
    highAmount: { enabled: false, points: 30 },
    rapidTransactions: { enabled: false, points: 25 },
    newDevice: { enabled: false, points: 15 },
    newLocation: { enabled: false, points: 20 },
    unusualTime: { enabled: false, points: 10 },
  });

  // Clamping verification
  assert.equal(customConfig.rules.IMPOSSIBLE_TRAVEL.points, 100);
  assert.equal(customConfig.rules.IMPOSSIBLE_TRAVEL.maxSpeedKmh, 50);

  const now = new Date('2026-12-10T02:00:00.000Z').getTime();
  const allDisabledResult = evaluateRulesAgainstHistory(
    {
      customerId: 'CUST-DISABLED',
      amount: 99999,
      deviceId: 'DEV-NEW',
      location: 'Tokyo, JP',
      latitude: 35.6762,
      longitude: 139.6503,
      ipAddress: '203.0.113.99',
      timestamp: new Date(now),
    },
    [
      {
        amount: 50,
        deviceId: 'DEV-OLD',
        location: 'New York, US',
        latitude: 40.7128,
        longitude: -74.006,
        timestamp: new Date(now - 5 * 60 * 1000),
      },
    ],
    customConfig,
    {
      sharedDeviceTransactions: [{ customerId: 'CUST-OTHER', deviceId: 'DEV-NEW', timestamp: new Date(now - 1000) }],
      sharedIpTransactions: [{ customerId: 'CUST-OTHER', ipAddress: '203.0.113.99', timestamp: new Date(now - 1000) }],
    }
  );

  assert.equal(allDisabledResult.riskScore, 0);
  assert.equal(allDisabledResult.triggeredRules.length, 0);
});
