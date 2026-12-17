# NEXORA - Intelligent business operations & workflow automation platform

**One Platform. Smarter Operations. Better Decisions.**

NEXORA is a multi-tenant operations platform for companies and educational institutions. Its foundation is the Operational Intelligence Loop: Observe, Detect, Analyze, Simulate, Recommend, Optimize, and Measure. Operational findings must be grounded in persisted organizational data; an empty organization is shown as empty, not populated with sample metrics.

## Workspace 

- `frontend/` is the JavaScript React + Vite browser application.
- `backend/` is the JavaScript Express API and MongoDB integration.
- `docs/` describes the architecture, API, database foundations, and security boundaries.

NEXORA has its own dependencies, environment configuration, Vercel frontend setup, and Render backend blueprint.

## Phase 2 authentication and organization setup

The backend supports organization registration for companies and colleges, bcrypt password hashes, HttpOnly access cookies, rotating refresh cookies backed by hashed session records, logout/revocation, authenticated session lookup, active organization membership checks, and organization-role permissions. The frontend provides registration, login, organization onboarding, and organization profile screens. New organizations start empty; no sample people, work, or metrics are seeded.

Mutating cookie-authenticated requests require an allowed request origin. The browser API client sends credentials and retries an expired access session once through the refresh endpoint. Production session cookies are Secure and SameSite=None for separated frontend/API origins; set a shared-site deployment domain and test supported browser privacy settings before a public launch.

Organization profile endpoints scope reads and writes to the authenticated user's active membership.

## Phase 3 core operations

The current operations foundation adds tenant-scoped departments, people/memberships, custom roles, recipient-private notifications, projects, tasks and append-oriented task history. APIs validate relationships, support filtering and pagination, and constrain managers to assigned departments. Employees only see their assigned tasks and can update their status. Invitations use one-time hashed tokens with expiry; task assignment/update notifications are based on persisted events. The React workspace connects these features to the API with loading, empty, error and success states.

## Phase 4 workflow foundation

The visual workflow builder provides a React Flow canvas, editable node settings, server-side graph validation, draft saves, immutable published versions, version history, and persisted execution monitoring. Supported nodes are Start, Task, Approval, Condition, and End. Task nodes create real tasks through the task service; conditions evaluate safe `input.*` context values; each execution is pinned to one published version and records progress and outcomes. Transient failures can be retried with per-node idempotency so a task is not duplicated. Approval nodes pause execution until sequential approval decisions are complete.

Approval management supports departmental inboxes, submitted requests, mandatory rejection/change-request reasons, resubmission, cancellation, chronological history, and recipient notifications. Automation rules support bounded conditions and task, notification, and published-workflow actions. Event logs are idempotent, retain action-level outcomes, stop on failure, and allow up to three explicit retries; automation-created events do not recursively trigger rules. Overdue-task processing supports both a permission-checked manual scan capped at 500 records per request and an optional background scheduler (`OVERDUE_SCHEDULER_ENABLED=true`) with bounded batches and a distributed MongoDB lease lock.

## Phase 5 operational intelligence

The operational intelligence dashboard, bottleneck view, workload view, and reliability indicators compute live read-only aggregates from tenant records. Signals cover overdue, stale, and unassigned open tasks, visible pending approvals, and failed workflow/automation runs. Every finding includes a bounded sample of source records and a deterministic review prompt; team-member workload names require manager/admin permission. Thresholds are explicit (seven days without task updates and a 30-day failed-run window). Empty data produces zero counts and no findings; the feature does not invent metrics, calculate an opaque risk score, or claim to use AI. Assessment snapshots and background analysis are not persisted or scheduled in this phase.

The workflow digital twin pairs the currently published workflow graph with up to 500 real execution records from the last 90 days, including node timing and observed failures. The what-if simulator saves bounded task-time and approval-wait assumptions against that measured baseline and pins each scenario to its published version. Projections are labeled hypothetical, require completed timing samples, and do not alter workflow/task/approval state or claim quality/outcome effects.

Reports provide a live operational snapshot with a CSV export and explicitly do not imply historical trends. The business assistant answers supported operational questions from the caller's scoped records with evidence references; it does not claim to use an external language model. Personal settings allow members to change their display name and save a light, dark, or purple theme preference.

## Phase 6 process mining engine

The Process Mining Engine (`/process-mining` and `/api/v1/intelligence/process-mining/*`) reconstructs standardized process events from persisted `WorkflowExecution`, `WorkflowVersion`, `TaskHistory`, and `ApprovalAction` records (explicitly tagging derived pause events). It discovers observed activity graphs and transitions, groups process variants, detects statistically supported bottlenecks (requiring at least 2 completed timing samples), checks conformance against the exact immutable `WorkflowVersion` used at execution time, provides a paginated execution explorer, and generates deterministic improvement recommendations requiring human approval. Analysis windows default to 90 days (max 365 days) and are capped at 500 executions per request.

## Phase 7 organizational dependency graph

The Organizational Dependency Graph (`/dependency-graph` and `/api/v1/intelligence/dependency-graph`) builds a tenant- and department-scoped graph across organizations, departments, projects, tasks (including explicit `dependsOnTaskIds` with circular-dependency rejection), workflows, executions, approvals, and permitted member nodes (`members:manage`). It supports upstream/downstream impact analysis (`/api/v1/intelligence/dependency-graph/impact/:nodeId`), blocked-task detection, cross-department dependency analysis, cycle detection, and evidence-only critical-path estimation.

## Local development

Requirements: Node.js 20+, npm, and MongoDB (local or MongoDB Atlas).

1. Copy `backend/.env.example` to `backend/.env` and set `MONGODB_URI` to a development database URI and `SESSION_SECRET` to a random secret of at least 32 characters.
2. Copy `frontend/.env.example` to `frontend/.env` if the API URL differs from the default.
3. Install each application's dependencies:

   ```sh
   npm --prefix backend install
   npm --prefix frontend install
   ```

4. Start the API and frontend in separate terminals:

   ```sh
   npm --prefix backend run dev
   npm --prefix frontend run dev
   ```

The API listens on port 5001 by default, with liveness at `/api/health` and readiness at `/api/ready`. Readiness reports unavailable when MongoDB is disconnected.

### Overdue Task Scheduler Configuration

The automatic overdue-task scheduler is disabled by default (`OVERDUE_SCHEDULER_ENABLED=false`). To enable it in `backend/.env`:

- `OVERDUE_SCHEDULER_ENABLED=true` (`true` or `false`, default `false`)
- `OVERDUE_SCHEDULER_INTERVAL_MS=60000` (polling interval in ms, `5000–86400000`)
- `OVERDUE_SCHEDULER_BATCH_SIZE=100` (max overdue tasks processed per cycle, `1–500`)
- `OVERDUE_SCHEDULER_LEASE_MS=120000` (distributed MongoDB lock lease duration in ms, `10000–3600000`)

## Verification

```sh
npm --prefix backend test
npm --prefix frontend test
npm --prefix frontend run build
```

See `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/DATABASE.md`, and `docs/SECURITY.md`.

