# NEXORA architecture

NEXORA is a JavaScript-only modular monolith with a React/Vite web application and an Express REST API backed by MongoDB/Mongoose. The isolated workspace lives in `nexora/`; it does not replace or share CloudPulse's application configuration.

```text
React + Vite
  React Router pages -> feature API client (Axios)
                     -> Express REST API
                        security middleware -> domain modules -> Mongoose -> MongoDB
```

The frontend separates page features, shared components, application routing, and API access. Bootstrap supplies responsive layout primitives while NEXORA's semantic CSS variables define light, dark, and purple themes. No organization data is held in the UI until delivered through authenticated API features.

The backend separates HTTP setup (`src/app.js`), process and database lifecycle (`src/server.js` and `src/config/`), shared middleware, and domain modules. Configuration is validated before connecting. Liveness is independent of MongoDB; readiness reports unavailable until the database connection is established. Startup errors are reported and terminate with a non-zero process status.

The workflow module (`src/modules/workflows/`) owns graph validation, draft/version lifecycle, tenant-scoped APIs, and persisted execution. The editor uses React Flow and sends only serializable node/edge fields to the API. Workflow drafts are editable; publication creates an immutable version, and executions retain the exact published version they ran. Publishing updates the workflow and version in a MongoDB transaction when connected to Atlas.

The workflow execution engine supports Start, Task, Condition, Approval, and End nodes. It executes acyclic graphs in order, persists node progress before side effects, uses per-execution/node task uniqueness for idempotent retries, and caps a run at 100 nodes. Conditions read only bounded JSON input under `input.*` and use allow-listed scalar operators. Task nodes call the existing task service. Approval nodes create persisted sequential approval requests and pause with a running execution until the final approval; rejection and cancellation fail that execution without pretending it completed.

Approval and automation services share the application runtime with task/workflow services. Approval actions are append-oriented, notify requesters and active approvers, and enforce tenant plus HOD department scope server-side. The automation engine consumes actual task, approval, and workflow events; it validates trigger conditions and action references, persists idempotent logs, uses a retry cap of three, and stops on action failure. Rule-generated work is marked as a bounded internal automation origin to prevent recursive rule execution. Overdue scans are user-triggered and capped at 500 tasks; scheduled background processing is not included.

Operational intelligence is a read-only service over persisted tasks, approvals, workflow executions, automation logs, departments, and memberships. Every query is limited to the authenticated tenant and authorized department scope; member workload names are joined only for manager/admin roles. The dashboard reports actual counts, a bounded sample of source record IDs, and transparent rules: overdue means an open task's due date is before now, stale means no update for seven days, and failed workflow/automation runs are counted over 30 days. Recommendations are deterministic prompts tied to those records—not model output, scores, or claims about configured service levels. Assessments are computed on demand and are not persisted as snapshots in this phase.

The workflow digital twin joins a workflow's current immutable published graph to up to 500 actual executions in a 90-day window. Node timing summaries use persisted node start/completion timestamps and remain empty when no samples exist. What-if simulations require measured completed runs, cap assumptions (task time −50%, approval-stage time −24 hours, weekly volume 1–10,000), and persist the source version, sample, assumptions and derived projection. Approval-node timing is the full node lifecycle, not an isolated queue-delay measure. Simulations are explicitly hypothetical: they do not execute, edit, or forecast outcomes for real operations.

Reports reuse the scoped intelligence service to render a current operational snapshot, with a browser-generated CSV export; they do not present live counts as historical trends. The business assistant maps supported questions to actual tenant/department-scoped metrics and bounded evidence references. It is deterministic Q&A, not an LLM integration, and unsupported topics receive a limitation message. Account settings update the user's display name and persisted theme preference through an authenticated account-level API; organization profile settings continue to use tenant authorization independently.

The Operational Intelligence Loop is the product's organizing domain model: observed records produce detectable conditions, analysis links findings to evidence and time ranges, simulations make assumptions explicit, recommendations cite evidence, and later observations measure outcomes. Empty organization areas show explicit empty states; the application contains no seeded people, operational metrics, fabricated findings, or simulated AI.

The Process Mining Engine (`src/modules/intelligence/processMining.js` and `ProcessMiningPage.jsx`) extends Operational Intelligence by reconstructing ordered actual and derived events from `WorkflowExecution`, `WorkflowVersion`, `TaskHistory`, and `ApprovalAction` records. It performs process discovery, variant grouping, median-baseline bottleneck detection, exact-version conformance checking, and deterministic improvement recommendations within bounded 500-execution, max-365-day windows.

The Organizational Dependency Graph (`src/modules/intelligence/dependencyGraph.js` and `DependencyGraphPage.jsx`) constructs bounded entity/relationship graphs from persisted tenant records and optional `Task.dependsOnTaskIds` links, providing BFS upstream/downstream impact analysis, cycle detection, and critical-path estimation when explicit dependency durations exist.

## Deployment

The Vercel SPA fallback is under `frontend/vercel.json`. `render.yaml` defines the isolated API service and requires MongoDB URI, session secret, and allowed CORS origins to be set in Render's secret/environment configuration. Never put server secrets in Vite variables or commit `.env` files.

