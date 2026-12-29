# REST API Documentation (`docs/API.md`)

Base URL: `/api`  
Protected endpoints require `Authorization: Bearer <sessionToken>` obtained from `/api/auth/login` or `/api/auth/activate`. Client-supplied employee IDs or role headers are ignored.

---

## 1. Health, Authentication, Activation & Password Reset

- `GET /api/health` — Returns `{ status, dataStore, authMode }`.
- `GET /api/auth/status` — Unauthenticated check returning `{ authMode: "password", passwordAuthEnabled: true }`.
- `POST /api/auth/login` — Body: `{ employeeId, password }`.
  - Returns `{ status: "AUTHENTICATED", token, authMode: "password", user }` for activated employees.
- `POST /api/auth/activate/request` — Body: `{ employeeId }`. Sends an individual, random single-use 8-character activation code (valid 15 minutes, max 5 failed attempts) via company SMTP; returns generic confirmation message to prevent account enumeration.
- `POST /api/auth/activate` — Body: `{ employeeId, verificationCode, newPassword, confirmPassword }`. Validates the emailed code, sets individual `scrypt`-hashed password (8–128 chars, letters + numbers), marks account activated, and returns `{ status: "AUTHENTICATED", token, authMode: "password", user }`.
- `POST /api/auth/forgot-password` — Body: `{ employeeId }`. Generates SHA-256-hashed verification code and sends a `PASSWORD_RESET` email via SMTP; returns generic confirmation message without exposing any token.
- `POST /api/auth/reset-password` — Body: `{ employeeId, verificationCode, newPassword, confirmPassword }`. Validates the emailed code (15-minute expiry, 5 failed attempt lockout, single-use), resets password, and revokes active sessions.
- `POST /api/auth/logout` *(authenticated)* — Revokes current backend session token.
- `GET /api/auth/me` *(authenticated)* — Returns authenticated employee profile from verified backend session.

---

## 2. Directory & GPS Part Master Lookup

- `GET /api/departments` — Lists departments with `approvalChainPreview`.
- `GET /api/parts?q=<search>` — Searches GPS parts via `IGpsPartMasterService`.
- `GET /api/parts/:partNumber` — Looks up a single GPS part.

---

## 3. Requests, Sequential Approval & Audit

- `GET /api/dashboard`, `GET /api/requests/next-change-no`, `GET /api/requests`
- `GET /api/requests/:id` — Request details, Change Point rows, and Stages 1–5 timeline.
- `GET /api/requests/:id/pdf` — Generates and downloads a DMR1213-style A4 landscape PDF for the request (read-only; enforces department/GPS visibility rules).
- `POST /api/requests/drafts`, `PUT /api/requests/:id/draft`, `POST /api/requests/:id/cancel`
- `POST /api/requests/submit`, `POST /api/requests/:id/submit` — Validates mandatory fields; initializes Stages 1–5 (`currentStage: 1`, `status: 'IN_APPROVAL'`); logs submission confirmation and Stage 1 approval request preview.
- `POST /api/requests/:id/approve`, `POST /api/requests/:id/reject` — Sequential approval/rejection for Stages 1–5 (`expectedStage` 1..5); Stage 5 approval marks `FINAL_APPROVED`.
- `GET /api/notifications`, `GET /api/audit-events`
- `GET /api/admin/setup`, `PUT /api/admin/mappings/:departmentId` *(ADMIN)*
