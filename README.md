# GPS Part Specification Change Management Web Application

An enterprise web application for managing GPS part specification and change point requests, built from standard form `DMR1213.pdf`.

> **Development Authentication & Docker-Free Notice:**  
> This project runs **without Docker or Docker Compose** using a seeded local JSON store (`DATA_STORE=local-json`) and mock integration adapters. **Production authentication (Company SSO / Microsoft Entra ID), company email delivery, GPS Part Master API, and the production database are NOT yet connected.** Production auth remains disabled until IT provides the required configuration.

---

## Key Features Implemented

- **Employee Login, First-Time Activation & Password Reset**:
  - Clean dark navy and white Employee Login page (`Employee ID`, `Password`, Show/Hide Password control, `Forgot Password?` link, `Sign In` button, and `First-time account activation` option).
  - Backend stores only `crypto.scrypt` salted password hashes (never plain text) and issues opaque SHA-256-hashed backend session tokens (`Authorization: Bearer <token>`).
  - First-time login with the dev temporary password requires setting and confirming an individual password before accessing the application; subsequent logins require the individual password.
  - Forgot Password generates a mock verification code sent through the development email preview log (`DEV_PREVIEW_LOG`).
- **Form Faithful to `DMR1213.pdf`**:
  - **Specification Change Information**: Read-only `Change No.` (shows `"Auto-generated upon submission"` prior to submit; assigns `GPS+MMYY+Serial` **only upon successful submission**), mandatory `Type` (`Change` / `Disuse`), `Location/Division` (`GD` / `TNGA` / `Common`), `Line` (`Head` / `Block` / `Crank` / `Common`), text `Operation`, text `Purpose`, and text `Changing Point`.
  - **Change Point Information**: Editable table with auto-numbered `Sl. No.`, `Add Row`, searchable `GPS Part Number` dropdown connected to the Part Master service, auto-populated read-only `Item Description & Specification`, mandatory `Present`, optional `Proposed` and `Remarks`, and row removal.
  - **Requester Department & Approval Routing**: Mandatory `Requester's Department` (drives approval routing) and `Requester's PIC Email ID`.
  - **Excluded Sections Enforced**: `Part Details`, `How to Change`, and `Old Part Treatment` are excluded on both frontend and backend.
- **Department & GPS Visibility Scoping**:
  - Non-GPS department users see and access requests belonging to their own department (`requesterDeptId`), enforced on backend endpoints (`/api/dashboard`, `/api/requests`, `/api/requests/:id`, `/api/notifications`, `/api/audit-events`).
  - Authorized GPS department/role users and `ADMIN` can view requests across all departments.
- **Role-Based Navigation & Admin Restriction**:
  - Single `Create Request` navigation entry in the top navigation bar (no duplicate `New Request` / redundant buttons).
  - **Dev / Admin Setup** and global development email preview logs are restricted exclusively to `ADMIN` (`EMP9001`) on both frontend routes/nav and backend API endpoints (`403` for all non-admin roles).
- **Sequential Approval Workflow (5 Stages after submission)**:
  - Submission: Requester submits the request *(not an approval stage)*
  1. `Requester's Department Manager` *(from requester's selected department)*
  2. `Requester's Department HOD` *(from requester's selected department)*
  3. `GPS Department TL/GL` *(from GPS department mapping)*
  4. `GPS Department Deputy Manager (DM)` *(from GPS department mapping)*
  5. `GPS Manager/HOD — Final Approval` *(from GPS department mapping)*
  - After Stage 5 approval: request becomes **Final Approved** and the requester receives a development email preview.

---

## Development Mock Test Accounts

Seeded test employees live in the mock directory (`backend/src/repositories/seedData.ts`, separated from credential storage). All unactivated accounts start with the development temporary password configured via `DEV_TEMP_PASSWORD` in `.env` (default in `.env.example`: `TempPass#2026`). **Shared/temporary dev passwords are strictly blocked when `NODE_ENV=production`.**

| Employee ID | Fictional Name | Official-Style Mock Email | Department | Role |
|---|---|---|---|---|
| `EMP1001` | Alex Carter | `alex.carter@gps-demo.invalid` | Engine Assembly (`ASSY`) | Requester |
| `EMP1002` | Priya Nair | `priya.nair@gps-demo.invalid` | Engine Assembly (`ASSY`) | Dept Manager (Stage 1 for `ASSY`) |
| `EMP1003` | Kenji Takahashi | `kenji.takahashi@gps-demo.invalid` | Engine Assembly (`ASSY`) | Dept HOD (Stage 2 for `ASSY`) |
| `EMP2001` | Elena Novak | `elena.novak@gps-demo.invalid` | Precision Machining (`MACH`) | Requester |
| `EMP2002` | Marcus Reed | `marcus.reed@gps-demo.invalid` | Precision Machining (`MACH`) | Dept Manager (Stage 1 for `MACH`) |
| `EMP2003` | Suresh Patel | `suresh.patel@gps-demo.invalid` | Precision Machining (`MACH`) | Dept HOD (Stage 2 for `MACH`) |
| `EMP3001` | Hana Sato | `hana.sato@gps-demo.invalid` | GPS Inventory & Planning (`GPS`) | GPS Dept TL/GL (Stage 3) |
| `EMP3002` | Ravi Verma | `ravi.verma@gps-demo.invalid` | GPS Inventory & Planning (`GPS`) | GPS Dept Deputy Manager (DM) (Stage 4) |
| `EMP3003` | Meera Kapoor | `meera.kapoor@gps-demo.invalid` | GPS Inventory & Planning (`GPS`) | GPS Manager/HOD (Stage 5 Final Approval) |
| `EMP9001` | David Chen | `david.chen@gps-demo.invalid` | GPS Inventory & Planning (`GPS`) | Dev Setup Admin (`ADMIN`, separate) |

---

## Setup & Running Locally (Docker-Free)

```powershell
Copy-Item .env.example .env
npm install --prefix backend
npm install --prefix frontend
npm run db:generate

# Terminal 1 — Backend API (http://localhost:4000)
npm run dev:backend

# Terminal 2 — Frontend UI (http://localhost:5173)
npm run dev:frontend
```

---

## Running Tests & Builds

```powershell
npm test
npm run typecheck
npm run build
```

---

## Documentation Index

- [TASKS.md](file:///c:/Users/Hp/OneDrive/Desktop/DMR/TASKS.md)
- [docs/ARCHITECTURE.md](file:///c:/Users/Hp/OneDrive/Desktop/DMR/docs/ARCHITECTURE.md)
- [docs/API.md](file:///c:/Users/Hp/OneDrive/Desktop/DMR/docs/API.md)
- [docs/IT_INTEGRATION_CHECKLIST.md](file:///c:/Users/Hp/OneDrive/Desktop/DMR/docs/IT_INTEGRATION_CHECKLIST.md)
- [docs/IT_API_REQUIREMENTS.md](file:///c:/Users/Hp/OneDrive/Desktop/DMR/docs/IT_API_REQUIREMENTS.md)
- [docs/OPEN_QUESTIONS.md](file:///c:/Users/Hp/OneDrive/Desktop/DMR/docs/OPEN_QUESTIONS.md)
