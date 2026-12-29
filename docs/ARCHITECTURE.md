#+ System Architecture (`docs/ARCHITECTURE.md`)

## 1. High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│ Frontend: React + TypeScript + Tailwind CSS (Vite)                      │
│  Login (Employee ID + Password + SMTP Activation) | Dashboard | My Req  │
│  Request Form (Sec A: Basic | Sec B: Table | Sec C: Dept & PIC Email)   │
│  Approval Inbox | Details / 6-Stage Timeline / Audit / Email Previews   │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ REST JSON (/api/*)
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Backend: Node.js + Express + TypeScript                                 │
│  Middleware: Helmet, CORS, DB AuthRateLimit, Password Auth (EmployeeID) │
│  Services: RequestService, WorkflowService, ChangeNoService,            │
│            AuditService, AdminSetupService                              │
│  Validation: Zod Schemas (Draft vs Submit, Mandatory *, Excluded guard) │
└──────────────┬────────────────────────────────────────┬─────────────────┘
               │                                        │
               ▼                                        ▼
┌─────────────────────────────┐        ┌──────────────────────────────────┐
│ Integration Interfaces      │        │ IDataRepository (Persistence)    │
│ - IGpsPartMasterService (API) │        │ - PrismaRepository (PostgreSQL   │
│ - IEmployeeDirectory (API)  │        │   via createProductionDataRepo)  │
│ - RepositoryApprovalMapping │        │   (LocalDevRepository isolated   │
│ - IAuthService (Password)   │        │    to non-production dev/tests)  │
│ - INotificationService(SMTP)│        └──────────────────────────────────┘
└─────────────────────────────┘
```

## 2. Post-Submission Sequential Approval State Machine (Stages 1–5)

```mermaid
flowchart LR
    Draft["DRAFT (Stage 0)"] -->|"Submit (Select Dept + Valid * + >=1 Row)"| S1["Stage 1: Requester's Dept Manager (PENDING)"]
    S1 -->|Approve| S2["Stage 2: Requester's Dept HOD (PENDING)"]
    S2 -->|Approve| S3["Stage 3: GPS Dept TL/GL (PENDING)"]
    S3 -->|Approve| S4["Stage 4: GPS Dept Deputy Manager (DM) (PENDING)"]
    S4 -->|Approve| S5["Stage 5: GPS Manager/HOD Final Approval (PENDING)"]
    S5 -->|Approve| Final["FINAL_APPROVED + Notify Requester"]
    S1 -->|Reject + Comment| Rej["REJECTED / Halted + Notify Requester"]
    S2 -->|Reject + Comment| Rej
    S3 -->|Reject + Comment| Rej
    S4 -->|Reject + Comment| Rej
    S5 -->|Reject + Comment| Rej
```

### Key Rules Enforced
1. **Department & GPS Routing**: `RequestService.submitNewOrDraft` resolves Stages 1–2 from the **requester's selected department** mapping and Stages 3–5 from the **configured GPS department** mapping (`gpsTlGlId`, `gpsDmId`, `gpsHodId`), never reusing requester's Dept Manager/HOD for GPS stages.
2. **Sequential Isolation**: Only `stageNumber === currentStage` with `status === 'PENDING'` can be acted on; out-of-order attempts return `409 Conflict`, and unauthorized actors return `403 Forbidden`.
3. **Stage-Gated Notifications**: Stage `N+1` approver receives an `APPROVAL_REQUEST` preview **only after** Stage `N` is approved.
4. **Rejection Halt**: Rejection requires non-empty comments, stops the workflow (`REJECTED` or configurable `RETURNED_FOR_CORRECTION`), marks remaining stages `SKIPPED`, and notifies only the requester.
