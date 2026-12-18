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
│   │   ├── components/          # Reusable UI, layout, modals, notification bell
│   │   ├── context/             # AuthContext (session, login, register, RBAC helpers)
│   │   ├── pages/               # Dashboard, Transactions, Alerts, Investigation, Analytics, Team
│   │   └── utils/               # Currency and date formatters
└── server/                      # Express + Mongoose MVC backend
    ├── src/
    │   ├── config/              # MongoDB connection & configurable fraud thresholds
    │   ├── controllers/         # Auth, Transactions, Alerts, Investigations, Analytics
    │   ├── middleware/          # JWT protect, RBAC authorize, validation, error handler
    │   ├── models/              # User, Transaction, Alert, InvestigationLog schemas
    │   ├── routes/              # REST API route definitions
    │   ├── seed/                # Fictional dataset generator (seedData.js)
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
   - Indexes: `{ customerId: 1, timestamp: -1 }`, `{ riskLevel: 1, status: 1 }`, `{ timestamp: -1 }`, `{ deviceId: 1, timestamp: -1 }`, `{ ipAddress: 1, timestamp: -1 }`.
3. **`Alert`** (`alerts`)
   - Fields: `alertId` (unique), `transaction` (`ObjectId -> Transaction`, **unique index prevents duplicates**), `customerId`, `severity`, `riskScore`, `reasons[]`, `status` (`Open` | `Investigating` | `Confirmed Fraud` | `False Positive` | `Resolved`), `assignedTo` (`ObjectId -> User`), `isRead`, `readAt`, `resolvedAt`.
   - Indexes: `{ status: 1, severity: 1, createdAt: -1 }`.
4. **`InvestigationLog`** (`investigationlogs`)
   - Fields: `transaction` (`ObjectId -> Transaction`), `alert` (`ObjectId -> Alert`), `investigator` (`ObjectId -> User`), `actionType`, `decision`, `notes`, `previousStatus`, `newStatus`.
   - Indexes: `{ transaction: 1, createdAt: -1 }`.

---

## Explainable Fraud Scoring System

Every new transaction is evaluated against the customer's historical transactions in MongoDB using configurable thresholds (`server/src/config/fraudConfig.js`):

| Rule | Condition | Points |
| :--- | :--- | :---: |
| **Impossible Travel (Geo-Velocity)** | Both current and recent prior tx have coordinates, `distance >= 100 km`, and implied travel speed `> 900 km/h` (Haversine). Safely skipped if coordinates are missing. | **+35** |
| **Unusually High Amount** | With history: `amount >= max(customerAvg * 3, 2500)`. Without history: only if `amount >= 10000`. | **+30** |
| **Multiple Rapid Transactions** | `>= 3` prior customer transactions within `10` minutes of the transaction timestamp. | **+25** |
| **Shared Device Across Accounts** | Same `deviceId` used by `>= 1` other customer account within `168` hours (7 days). | **+25** |
| **New Location Detected** | Customer has prior history and normalized `location` has never been seen before. | **+20** |
| **New Device Detected** | Customer has prior history and `deviceId` has never been seen before. | **+15** |
| **Shared IP Indicator** | Same `ipAddress` used by other accounts within `168` hours (`+10` baseline; `+20` if `>= 2` other accounts within `60` min). Never treated as fraud alone (protects public/NAT IPs). | **+10 / +20** |
| **Unusual Transaction Time** | Transaction occurs between `00:00` and `04:59` UTC. | **+10** |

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
- `GET /api/analytics/dashboard` — Live KPIs, daily activity, risk distribution, recent flags & alerts
- `GET /api/analytics/overview?range=30d` — Multi-chart analytics dataset (`7d`, `30d`, `90d`, `all`)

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
