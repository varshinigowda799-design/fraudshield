# FraudShield — AI-Assisted Fraud Detection and Risk Monitoring System

FraudShield is a full-stack MERN financial transaction monitoring platform designed for Security Operations (SOC) administrators and fraud analysts. It ingests financial transactions, evaluates suspicious patterns through an **explainable rule-based risk scoring engine**, automatically raises high-risk security alerts without duplicate generation, provides a full investigation audit trail, and renders real-time analytics from live MongoDB aggregations.

> **Transparency Notice**: FraudShield implements a deterministic, configurable **explainable rule-based fraud detection prototype**. It does not use a trained machine learning model, and it never automatically labels a flagged transaction as `Confirmed Fraud` without human analyst review.

---

## Problem Statement

Digital banking and online payment platforms process high volumes of financial transactions, making them vulnerable to unauthorized transfers, account takeovers, and rapid-burst card abuse. Manual reviews delay fraud detection until after financial loss occurs, while opaque black-box alerts generate high false-positive rates without explaining *why* a transaction was flagged.

**FraudShield** solves this by combining real-time transaction ingestion, an explainable 5-rule risk scoring engine (`0–100`) compared against each customer's MongoDB history, duplicate-safe automatic alert generation, role-based analyst assignment and investigation audit logs, and live MongoDB-backed risk analytics.

---

## Key Features

- **JWT Authentication, RBAC & Team Management**
  - Secure registration (with department selection) & login with `bcryptjs` password hashing and signed JWTs.
  - Protected frontend routes and Express authorization middleware (`admin` and `analyst` roles).
  - Admin-only **Team & Roles** console (`/team`) to promote/demote roles and activate or deactivate user accounts.
- **Dynamic Operations Dashboard**
  - Real-time KPIs computed via MongoDB aggregations: Total Transactions, Safe Transactions, Suspicious Transactions, High-Risk Transactions, Confirmed Fraud Cases, and Total Volume.
  - Recharts visualizations for Daily Transaction Activity and Fraud Risk Distribution, plus recent suspicious transactions and latest security alerts.
- **Transaction Management**
  - Add transactions (automatically scored on save), view detailed rule breakdowns, re-score existing records, and Admin-only editing of permitted fields.
  - Search by transaction ID, customer ID, location, or device ID; filter by risk level, status, and date range; sort by date, amount, or risk score; server-side pagination.
- **Explainable Fraud Detection Engine**
  - Evaluates each transaction against the customer's prior MongoDB history and cross-account sharing patterns across **8 transparent rules** (score capped at `100`):
    - High Amount, Rapid Burst, New Location, New Device, Unusual Hour
    - **Geo-Velocity / Impossible Travel**: Haversine distance & speed calculation between coordinates (safely skipped when coordinates are omitted)
    - **Shared Device & Shared IP Detection**: Cross-account sharing checks over configurable windows (treats shared public/NAT IPs as a low-weight contextual signal rather than automatic fraud)
  - Missing customer history is **never** treated as proof of fraud.
- **Fraud Alert Management & In-App Notifications**
  - Automatic duplicate-safe alert generation (`unique` transaction index) for High-Risk transactions (`60–100`).
  - Filter alerts by severity and status (`Open`, `Investigating`, `Confirmed Fraud`, `False Positive`, `Resolved`), assign to analysts, and sync linked transaction status.
  - Notification bell with unread badge, recent alert preview, mark-as-read actions, and 15-second polling.
- **Investigation Center**
  - Prioritized suspicious case queue, explainable rule scorecards, customer historical baseline comparison, investigation notes & final decisions, and persistent `InvestigationLog` audit timeline.
- **Fraud Analytics**
  - 6 interactive Recharts charts (Daily Transaction Trends, Fraud Cases by Date, Risk-Level Distribution, Safe vs Suspicious Breakdown, Transaction Amount Analysis, and Alert Resolution Statistics) with `7d` / `30d` / `90d` / `All` range filters.

---

## Tech Stack

- **Frontend**: React 18, Vite, JavaScript, Tailwind CSS, Axios, React Router DOM, Recharts, Lucide React
- **Backend**: Node.js, Express.js, Mongoose, JWT (`jsonwebtoken`), `bcryptjs`, `express-validator`, Helmet, CORS, Morgan
- **Database**: MongoDB (with `mongodb-memory-server` available in `devDependencies` for isolated testing/preview)

---

## Project Architecture

```text
fraudshield/
├── .env.example                 # Root environment variable template
├── .gitignore                   # Git exclusions (.env, node_modules, dist)
├── README.md                    # Complete project documentation
├── client/                      # React + Vite + Tailwind CSS frontend
│   ├── src/
│   │   ├── api/                 # Axios instance with JWT interceptors
│   │   ├── components/
│   │   │   ├── common/          # ProtectedRoute, RiskBadge, StatusBadge, StatCard, Modal
│   │   │   ├── investigations/  # DeviceSharingTimeline, FraudNetworkGraph
│   │   │   ├── layout/          # AppLayout, Sidebar, Navbar, NotificationBell
│   │   │   └── transactions/    # TransactionFormModal, TransactionDetailModal
│   │   ├── context/             # AuthContext (session, login, register, RBAC helpers)
│   │   ├── pages/               # Dashboard, Transactions, Alerts, Investigation, Analytics, Team, Settings
│   │   └── utils/               # Currency and date formatters
└── server/                      # Express + Mongoose MVC backend
    ├── src/
    │   ├── config/              # MongoDB connection, demo guards & runtime fraud config
    │   ├── controllers/         # Auth, Transactions, Alerts, Investigations, Analytics, Settings
    │   ├── middleware/          # JWT protect, RBAC authorize, validation, error handler
    │   ├── models/              # User, Transaction, Alert, InvestigationLog, FraudRuleSettings
    │   ├── routes/              # REST API route definitions
    │   ├── seed/                # Non-destructive demo seed (seedData.js) & admin creator (createAdmin.js)
    │   ├── services/            # Reusable explainable fraudDetectionService
    │   └── utils/               # Token generation & input sanitization helpers
    └── tests/                   # Node test runner unit & Supertest API integration tests
```

---

## Database Documentation (Mongoose Models)

1. **`User`** (`users`)
   - Fields: `name`, `email` (unique), `password` (bcrypt hashed, `select: false`), `role` (`admin` | `analyst`), `department`, `isActive`, `lastLogin`.
   - Indexes: unique index on `email`, compound index `{ role: 1, isActive: 1 }`.
2. **`Transaction`** (`transactions`)
   - Fields: `transactionId` (unique), `customerId`, `amount`, `transactionType`, `location`, `latitude` (optional `-90..90`), `longitude` (optional `-180..180`), `deviceId`, `ipAddress`, `timestamp`, `riskScore` (0–100), `riskLevel` (`Low` | `Medium` | `High`), `status` (`Approved` | `Under Review` | `Flagged` | `Confirmed Fraud` | `Cleared` | `Blocked`), `triggeredRules[]` (`ruleCode`, `ruleName`, `points`, `description`, `details`), `notes`, `createdBy` (`ObjectId -> User`).
   - Indexes: `{ customerId: 1, timestamp: -1 }`, `{ customerId: 1, timestamp: -1, latitude: 1, longitude: 1 }`, `{ riskLevel: 1, status: 1 }`, `{ timestamp: -1 }`, `{ deviceId: 1, timestamp: -1 }`, `{ ipAddress: 1, timestamp: -1 }`, `{ 'triggeredRules.ruleCode': 1, timestamp: -1 }`.
3. **`Alert`** (`alerts`)
   - Fields: `alertId` (unique), `transaction` (`ObjectId -> Transaction`, **unique index prevents duplicates**), `customerId`, `severity`, `riskScore`, `reasons[]`, `status` (`Open` | `Investigating` | `Confirmed Fraud` | `False Positive` | `Resolved`), `assignedTo` (`ObjectId -> User`), `isRead`, `readAt`, `resolvedAt`.
   - Indexes: `{ status: 1, severity: 1, createdAt: -1 }`.
4. **`InvestigationLog`** (`investigationlogs`)
   - Fields: `transaction` (`ObjectId -> Transaction`), `alert` (`ObjectId -> Alert`), `investigator` (`ObjectId -> User`), `actionType`, `decision`, `notes`, `previousStatus`, `newStatus`.
   - Indexes: `{ transaction: 1, createdAt: -1 }`.
5. **`FraudRuleSettings`** (`fraudrulesettings`)
   - Singleton configuration document (`key: 'default'`, unique index) storing persistent Admin thresholds, lookback windows, minimum distinct account counts, and per-rule `enabled` toggles across all 8 fraud rules.

---

## Explainable Fraud Scoring System

Every new or re-evaluated transaction is scored synchronously against persisted `FraudRuleSettings` (falling back safely to defaults in `server/src/config/fraudConfig.js`). This is an **explainable, rule-based fraud detection system** — it does **not** use a trained machine learning model.

| Rule | Default Condition | Default Points |
| :--- | :--- | :---: |
| **Impossible Travel (Geo-Velocity)** | Both current and most recent valid prior tx within `72h` have coordinates, `distance >= 100 km`, and implied speed `> 900 km/h` (Haversine). Safely skipped when coordinates are missing/invalid. | **+35** |
| **Unusually High Amount** | With history: `amount >= max(customerAvg * 3, 2500)`. Without history: only if `amount >= 10000`. | **+30** |
| **Multiple Rapid Transactions** | `>= 3` prior customer transactions within `10` minutes of the transaction timestamp. | **+25** |
| **Shared Device Across Accounts** | Same `deviceId` observed across `>= 2` distinct customer accounts within `168` hours (7 days). | **+25** |
| **New Location Detected** | Customer has prior history and normalized `location` has never been seen before. | **+20** |
| **New Device Detected** | Customer has prior history and `deviceId` has never been seen before. | **+15** |
| **Shared IP Indicator** | Same `ipAddress` observed across `>= 2` distinct accounts within `168h` (`+10`); or `>= 3` distinct accounts within `60` min (`+20`). Capped below `30` so shared public/NAT IPs never prove fraud alone. | **+10 / +20** |
| **Unusual Transaction Time** | Transaction occurs between `00:00` and `04:59` UTC. | **+10** |

### Geo-Velocity & Haversine Formula Overview
1. Validates that both the incoming transaction and historical candidates carry finite coordinates within `-90..90` latitude and `-180..180` longitude and valid timestamps.
2. Uses a dedicated indexed MongoDB query (`{ customerId: 1, timestamp: -1, latitude: 1, longitude: 1 }`) within the configured lookback window so intervening non-geolocated transactions beyond 200 records never hide a recent geolocated transaction.
3. Computes great-circle distance using the Haversine formula with intermediate value clamped to `[0, 1]` to prevent floating-point `NaN` errors:
   - `a = sin²(Δφ/2) + cos(φ1)·cos(φ2)·sin²(Δλ/2)`
   - `c = 2 · atan2(√clamp(a, 0, 1), √(1 - clamp(a, 0, 1)))`
   - `distanceKm = 6371 · c`
4. Stores `previousTransactionId`, `distanceKm`, `elapsedMinutes`, `speedKmh`, `fromLocation`, `toLocation`, and explanation inside `triggeredRules[].details`.

### Shared Device & Shared IP Intelligence
- **Shared Device**: Tracks distinct customer accounts sharing a `deviceId` within `lookbackHours`, recording matching transaction timestamps, first/last observed times, and related account IDs for the **Device & IP Sharing Timeline** and **Fraud Network Graph**.
- **Shared IP**: Distinguishes network IP sharing from device sharing. Public Wi-Fi, office proxies, and mobile carrier NAT IPs legitimately serve many users, so shared IP points are capped below the Medium Risk threshold (`<= 29`) and treated strictly as contextual evidence requiring corroboration.

- **Maximum Score**: Capped at `100`.
- **Risk Classification**:
  - `0 – 29`: **Low Risk** (default status: `Approved`)
  - `30 – 59`: **Medium Risk** (default status: `Under Review`)
  - `60 – 100`: **High Risk** (default status: `Flagged`; automatically creates one `Alert`)

---

## REST API Endpoints

### Authentication (`/api/auth`)
- `POST /api/auth/register` — Register a new `analyst` account
- `POST /api/auth/login` — Authenticate and receive JWT + user profile
- `GET /api/auth/me` — Fetch current authenticated user *(Protected)*
- `GET /api/auth/analysts` — List active analysts/admins for alert assignment *(Protected)*
- `GET /api/auth/users` — List all team accounts including inactive users *(Admin only)*
- `PATCH /api/auth/users/:id/role` — Update user role or active status *(Admin only)*

### Transactions (`/api/transactions`) *(Protected: Admin, Analyst)*
- `GET /api/transactions` — List transactions with search, filters, sorting, and pagination
- `GET /api/transactions/:id` — Get transaction details and linked alert
- `GET /api/transactions/customer/:customerId/history` — Get customer historical spending & devices
- `POST /api/transactions` — Create transaction (supports optional `latitude` / `longitude`), run fraud engine (including Haversine geo-velocity and shared device/IP checks), auto-generate alert if High Risk
- `PUT /api/transactions/:id` — Edit permitted transaction fields including coordinates *(Admin only)*; re-evaluates score and synchronizes linked alerts
- `POST /api/transactions/:id/analyze` — Re-run fraud scoring on an existing transaction and synchronize linked alerts

### Alerts & Notifications (`/api/alerts`) *(Protected: Admin, Analyst)*
- `GET /api/alerts` — List alerts with severity, status, search, and pagination
- `GET /api/alerts/notifications` — Unread count and 10 most recent alerts
- `PATCH /api/alerts/notifications/read-all` — Mark all alerts as read
- `PATCH /api/alerts/:id/read` — Mark single alert as read
- `PATCH /api/alerts/:id/assign` — Assign alert (Admins assign anyone; Analysts self-assign)
- `PATCH /api/alerts/:id/status` — Update alert status and synchronize transaction status

### Investigations (`/api/investigations`) *(Protected: Admin, Analyst)*
- `GET /api/investigations/queue` — List Medium/High-risk & flagged cases
- `GET /api/investigations/:transactionId` — Full case dossier (transaction, coordinates, alert, baseline, history, `networkContext` shared device/IP accounts, logs)
- `POST /api/investigations/:transactionId/logs` — Add investigation note and/or decision

### Analytics (`/api/analytics`) *(Protected: Admin, Analyst)*
- `GET /api/analytics/dashboard` — Live KPIs, latest 30-day activity, risk distribution, recent flags & alerts
- `GET /api/analytics/overview?range=30d` — Multi-chart analytics dataset (`7d`, `30d`, `90d`, `all`) including `ruleTriggers`, `ruleSummary`, `rulePerformanceOverTime`, and `outcomeSummary`

### Admin Fraud Rule Settings (`/api/settings`)
- `GET /api/settings` — Fetch persisted `FraudRuleSettings` and computed `runtimeConfig` *(Admin, Analyst)*
- `PUT /api/settings` — Update rule thresholds, windows, points, and `enabled` toggles *(Admin only)*
- `POST /api/settings/reset` — Reset all fraud rule settings to sensible defaults *(Admin only)*

#### Example Request & Response (`PUT /api/settings`)
```json
// Request (Admin Bearer Token)
{
  "impossibleTravel": { "enabled": true, "maxSpeedKmh": 850, "lookbackHours": 48, "points": 35 },
  "sharedDevice": { "enabled": true, "lookbackHours": 168, "minDistinctAccounts": 2, "points": 25 },
  "sharedIp": { "enabled": true, "lookbackHours": 168, "points": 10, "rapidBurstPoints": 20 }
}

// Response (200 OK)
{
  "success": true,
  "message": "Fraud rule settings updated successfully.",
  "data": { "key": "default", "impossibleTravel": { "enabled": true, "maxSpeedKmh": 850, "minDistanceKm": 100, "lookbackHours": 48, "points": 35 } }
}
```

#### Example Request & Response (`POST /api/transactions` with Geo-Velocity)
```json
// Request
{
  "customerId": "CUST-1001",
  "amount": 3200,
  "transactionType": "Transfer",
  "location": "Tokyo, JP",
  "latitude": 35.6762,
  "longitude": 139.6503,
  "deviceId": "DEV-IPHONE-101",
  "ipAddress": "203.0.113.55"
}

// Response (201 Created)
{
  "success": true,
  "data": {
    "transaction": { "riskScore": 85, "riskLevel": "High", "status": "Flagged" },
    "alertCreated": true
  }
}
```

---

## Installation & Running Locally

### 1. Prerequisites
- Node.js `v18+` (tested on `v24.16.0`)
- MongoDB running locally (`mongodb://127.0.0.1:27017/fraudshield`) or a MongoDB Atlas URI
  *(Tip: For quick local evaluation without installing MongoDB, set `USE_IN_MEMORY_DB=true` in `server/.env`.)*

### 2. Configure Environment Variables
```bash
# Backend
cp server/.env.example server/.env
# Edit server/.env and set MONGO_URI and a strong JWT_SECRET

# Frontend
cp client/.env.example client/.env
```

### 3. Install Dependencies
```bash
cd server
npm install

cd ../client
npm install
```

### 4. Seed Sample Data (for external MongoDB)
```bash
cd server
npm run seed
```
Seeded demo credentials:
- **Admin**: `admin@fraudshield.io` / `Admin@1234`
- **Analyst**: `analyst@fraudshield.io` / `Analyst@1234`

### 5. Start Backend & Frontend
```bash
# Terminal 1 — Backend API (http://localhost:5000)
cd server
npm run dev

# Terminal 2 — Frontend Vite Dev Server (http://localhost:5173)
cd client
npm run dev
```

---

## Cloud Deployment (Render + Vercel)

1. **Database (MongoDB Atlas)**: Ensure your Atlas cluster allows connections from your host (`0.0.0.0/0` or Render outbound IPs) and copy your `MONGO_URI`.
2. **Backend (`server/` on Render)**:
   - Create a **Web Service** from your GitHub repo with **Root Directory** = `server`, **Build Command** = `npm install`, **Start Command** = `npm start`.
   - Set Environment Variables: `NODE_ENV=production`, `MONGO_URI`, `JWT_SECRET` (32+ random characters), `CLIENT_URL` (your Vercel URL, e.g. `https://fraudshield.vercel.app`), `USE_IN_MEMORY_DB=false`.
   - Create your first production admin safely from Render's Shell (demo credentials are blocked in `production`):
     ```bash
     ADMIN_NAME="Your Name" ADMIN_EMAIL="you@company.com" ADMIN_PASSWORD="StrongPassword#2026" npm run create-admin
     ```
3. **Frontend (`client/` on Vercel)**:
   - Import your GitHub repo with **Root Directory** = `client`, **Framework Preset** = `Vite`, **Build Command** = `npm run build`, **Output Directory** = `dist` (`client/vercel.json` handles React Router SPA rewrites).
   - Set Environment Variable `VITE_API_URL=https://<your-render-service>.onrender.com/api` and redeploy.

---

## Testing Instructions

Run the automated backend unit and Supertest API integration suite:
```bash
cd server
npm test
```

Verify the frontend production bundle compiles cleanly:
```bash
cd client
npm run build
```

---

## Security Hardening, Exports & Backup Recovery

### Security Improvements
- **API Rate Limiting (`express-rate-limit`)**: General API limiter (`300 req / 15m`), strict limiters on `/api/auth/login` (`10 / 15m`), `/api/auth/register` (`5 / 15m`), and password reset routes (`5 / 15m`), returning HTTP `429`. Uses `app.set('trust proxy', 1)` for Render/reverse proxies.
- **Production Environment Validation (`envValidator.js`)**: Rejects missing/weak `JWT_SECRET` (`< 32` chars or default placeholders), invalid `MONGO_URI`, `USE_IN_MEMORY_DB=true`, or wildcard `CLIENT_URL=*` in production, plus graceful `SIGTERM`/`SIGINT` shutdown.
- **Password Reset Workflow**: `POST /api/auth/forgot-password` and `POST /api/auth/reset-password` store only SHA-256 hashed single-use tokens with short expiry (`15` min default), prevent account enumeration, never log raw tokens, and skip cleanly when SMTP is unconfigured.
- **High-Risk Email Notifications**: Sends duplicate-safe alert notifications via `nodemailer` when new High-Risk alerts are created, recording `emailNotificationSent` / `emailNotificationStatus` on `Alert` without failing transaction creation on mail errors.
- **Report Exports (RBAC + CSV Injection Protection)**:
  - `GET /api/transactions/export/csv` — Escapes formula-leading characters (`=`, `+`, `-`, `@`, `\t`, `\r`) to neutralize spreadsheet formula injection.
  - `GET /api/investigations/:transactionId/export/pdf` — Streams a formatted PDF investigation report using `pdfkit`.

### MongoDB Backup & Recovery (Atlas + `mongodump`)
- **Atlas Continuous / Scheduled Backups**: Enable **Cloud Backups** in MongoDB Atlas (`Cluster0` → **Backup**), recommended daily snapshots with 7–30 day retention for production clusters.
- **Manual Backup (`mongodump`)**:
  ```bash
  mongodump --uri="$MONGO_URI" --out="./backups/fraudshield_$(date +%Y%m%d)"
  ```
- **Manual Restore (`mongorestore`)**:
  ```bash
  mongorestore --uri="$MONGO_URI" --nsInclude="fraudshield.*" "./backups/fraudshield_YYYYMMDD"
  ```
- *Never commit backup dumps or `.env` credentials to GitHub.*

### Dependency Audit Notes
- **Server (`npm audit` in `server/`)**: Reported transitive advisories on `mongodb` (`mongoose@8` / `mongodb-memory-server@10`, fix requires major upgrade `mongoose@9` / `mongodb-memory-server@12`) and `minimatch` (via dev-only `nodemon`). Skipped `npm audit fix --force` to avoid breaking changes.
- **Client (`npm audit` in `client/`)**: Reported `react-router` advisories via `react-router-dom@6` (fix requires major upgrade to `react-router-dom@7`). Skipped `--force` to preserve React Router v6 compatibility.

---

## Known Limitations

- **Rule-Based Engine (No Trained ML Model)**: Fraud scoring uses deterministic, configurable rules rather than an adaptive machine learning classifier.
- **Polling Notifications**: In-app notifications poll `/api/alerts/notifications` every 15 seconds instead of using persistent WebSockets (`Socket.io`).
- **UTC Time Window**: The unusual-hour rule evaluates `00:00–04:59 UTC` rather than per-customer local timezones.
- **Network SRV DNS**: On networks where Node.js `querySrv` DNS lookups are restricted, use the standard multi-host `mongodb://...` Atlas connection string in `server/.env`.

---

## AI Development Experience (Code0)

### How Code0 Assisted Development
I used the **Code0** VS Code extension (`https://marketplace.visualstudio.com/items?itemName=frigga.code0`) to review edge cases in the fraud scoring service, verify API validation and RBAC security, refine frontend components, and double-check database testing.

### Specific Development Tasks Using Code0
1. **Fraud Scoring Edge Cases (`server/src/services/fraudDetectionService.js`)**
   - **Code0 Help**: Reviewed `evaluateRulesAgainstHistory` for missing customer history and score-cap edge cases.
   - **Verified**: Ran `npm test` in `server/` and confirmed empty history scores `0` (`Low`) while combined rules cap at `100`.
   - **Outcome**: Confirmed neutral handling for new customers and no auto-`Confirmed Fraud` labeling.

2. **API Validation & RBAC Middleware (`server/src/routes/transactionRoutes.js`, `authRoutes.js`)**
   - **Code0 Help**: Checked `protect`, `authorize`, and `express-validator` ordering across protected routes.
   - **Verified**: Checked `apiIntegration.test.js` (`401` unauthenticated, `403` analyst restriction on `PUT /api/transactions/:id` and `GET /api/auth/users`).
   - **Outcome**: Clean `400`/`401`/`403` error handling with role access enforced.

3. **Registration & Admin Team UI (`client/src/pages/RegisterPage.jsx`, `TeamPage.jsx`)**
   - **Code0 Help**: Reviewed department selection on registration and state updates for admin role/status toggling.
   - **Verified**: Ran `npm run build` (`client/`) and tested registration and role updates in Chrome at `http://localhost:5173`.
   - **Outcome**: Working 5-department dropdown and instant UI updates synced to MongoDB.

4. **MongoDB Atlas & Isolated Testing (`server/src/config/db.js`, `server/tests/`)**
   - **Code0 Help**: Reviewed Atlas vs `mongodb-memory-server` connection switching so tests never touch production data.
   - **Verified**: Ran `npm run seed` against MongoDB Atlas (`30` transactions, `5` alerts, `3` users) and `npm test` (`8/8` passing).
   - **Outcome**: Persistent cloud storage in Atlas with repeatable isolated tests.

---

## Screenshots

### Security Operations Dashboard
![Dashboard](docs/screenshots/dashboard.png)

### Transaction Registry & Explainable Risk Breakdown
![Transactions](docs/screenshots/transactions.png)

### Fraud Alert Management Queue
![Fraud Alerts](docs/screenshots/alerts.png)

### Investigation Center & Audit Timeline
![Investigation Center](docs/screenshots/investigation.png)

### Fraud Risk Analytics Charts
![Fraud Analytics](docs/screenshots/analytics.png)
