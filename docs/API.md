# NEXORA API foundation

The API is versioned under `/api/v1`. The initial foundation exposes:

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Process liveness; does not imply database availability. |
| `GET` | `/api/ready` | Readiness; returns 503 until MongoDB is connected. |
| `GET` | `/api/v1` | API name and version. |
| `POST` | `/api/v1/auth/register` | Validate account/organization data and create an owner membership. |
| `POST` | `/api/v1/auth/accept-invitation` | Accept a one-time organization invitation and create the account/membership. |
| `POST` | `/api/v1/auth/login` | Verify credentials and issue an HttpOnly access/refresh cookie pair. |
| `POST` | `/api/v1/auth/refresh` | Rotate the hashed refresh session and issue a new access cookie. |
| `POST` | `/api/v1/auth/logout` | Revoke the current refresh session and clear cookies. |
| `GET` | `/api/v1/auth/session` | Return the authenticated user's active organization memberships. |
| `GET`, `PATCH` | `/api/v1/auth/profile` | Read or update the authenticated user's display name and saved light/dark/purple theme; email and tenant identity are not editable here. |
| `GET` | `/api/v1/auth/organization-context` | Resolve membership/role from `X-Organization-Id` for the authenticated user. |
| `GET` | `/api/v1/organizations/current` | Read the organization profile after membership and `organization:read` checks. |
| `PATCH` | `/api/v1/organizations/current/profile` | Update profile and regional preferences with `organization:manage`. |
| `POST` | `/api/v1/organizations/current/onboarding/complete` | Complete onboarding after explicit confirmation and tenant permission checks. |
| `GET`, `POST` | `/api/v1/departments` | Search and paginate departments; create departments with explicit permission. |
| `PATCH`, `DELETE` | `/api/v1/departments/:departmentId` | Update or remove a scoped department; removal is blocked while referenced. |
| `GET`, `POST` | `/api/v1/people` | List scoped memberships or add an existing account to the organization. |
| `PATCH`, `DELETE` | `/api/v1/people/:membershipId` | Update allowed membership fields or remove a member within authorized scope. |
| `GET`, `POST` | `/api/v1/people/invitations` | List invitations or create a time-limited, one-time invitation token. |
| `DELETE` | `/api/v1/people/invitations/:invitationId` | Revoke a pending invitation in the current tenant/department scope. |
| `GET`, `POST` | `/api/v1/roles` | List tenant roles or create a custom role using allow-listed permissions. |
| `PATCH`, `DELETE` | `/api/v1/roles/:roleId` | Update/delete tenant-scoped custom roles; built-in roles are immutable. |
| `GET` | `/api/v1/notifications` | List only the current membership's notifications with unread counts. |
| `PATCH` | `/api/v1/notifications/:notificationId/read` | Mark the current membership's notification as read. |
| `POST` | `/api/v1/notifications/read-all` | Mark all current-membership notifications as read. |
| `GET`, `POST` | `/api/v1/projects` | Search/paginate scoped projects or create a department-bound project. |
| `GET`, `PATCH`, `DELETE` | `/api/v1/projects/:projectId` | Read/update a scoped project or archive it when no active tasks remain. |
| `GET`, `POST` | `/api/v1/tasks` | List/search/filter/paginate visible tasks or create a task in an authorized project. |
| `GET`, `PATCH`, `DELETE` | `/api/v1/tasks/:taskId` | Read task plus paginated history, update it, or archive it while retaining history. |
| `GET`, `POST` | `/api/v1/workflows` | Search/paginate workflows visible in the tenant and department scope, or create a draft for an authorized department. |
| `GET` | `/api/v1/workflows/:workflowId` | Read workflow metadata, editable draft, and current published version. |
| `PUT` | `/api/v1/workflows/:workflowId/draft` | Save workflow metadata and a draft graph; invalid graphs remain drafts with validation errors. |
| `POST` | `/api/v1/workflows/:workflowId/validate` | Validate the saved draft and return structured graph/reference errors. |
| `POST` | `/api/v1/workflows/:workflowId/publish` | Validate and publish the draft as an immutable version. |
| `GET` | `/api/v1/workflows/:workflowId/versions` | List paginated draft/published version snapshots. |
| `GET` | `/api/v1/workflows/:workflowId/versions/:versionId` | Read a version belonging to the authorized workflow and tenant. |
| `POST` | `/api/v1/workflows/:workflowId/execute` | Execute a selected published version (or current version) with bounded input JSON and an `Idempotency-Key` header. |
| `GET` | `/api/v1/workflows/:workflowId/executions` | List paginated persisted workflow runs. |
| `GET` | `/api/v1/workflows/executions/:executionId` | Read an authorized run and node history. |
| `POST` | `/api/v1/workflows/executions/:executionId/retry` | Retry a persisted transient failure; task-node side effects are idempotent per execution and node. |
| `DELETE` | `/api/v1/workflows/:workflowId` | Archive a workflow when no pending or running executions remain; history is retained. |
| `GET`, `POST` | `/api/v1/approvals` | List paginated visible requests or submit a department-scoped request with sequential approver levels. |
| `GET` | `/api/v1/approvals/:requestId` | Read a permitted request, approver sequence, and chronological action history. |
| `POST` | `/api/v1/approvals/:requestId/approve` | Approve the active level; final approval resumes a linked workflow execution. |
| `POST` | `/api/v1/approvals/:requestId/reject` | Reject with a mandatory reason. |
| `POST` | `/api/v1/approvals/:requestId/request-changes` | Request changes with a mandatory comment; the requester may later resubmit. |
| `POST` | `/api/v1/approvals/:requestId/resubmit` | Resubmit a changes-requested request and restart its sequential approval levels. |
| `POST` | `/api/v1/approvals/:requestId/cancel` | Cancel a pending request as its requester or an authorized organization approver. |
| `GET`, `POST` | `/api/v1/automations` | Paginate rules or create a disabled rule with safe conditions and bounded actions. |
| `PUT` | `/api/v1/automations/:ruleId` | Replace a department-scoped rule configuration. |
| `PATCH` | `/api/v1/automations/:ruleId/enabled` | Enable or disable a validated rule. |
| `GET` | `/api/v1/automations/:ruleId/logs` | Read paginated persisted runs, action outcomes, and safe failure details. |
| `POST` | `/api/v1/automations/logs/:logId/retry` | Resume a failed run up to the three-attempt limit without replaying completed actions. |
| `POST` | `/api/v1/automations/overdue/dispatch` | Scan at most 500 overdue tasks in the caller's authorized departments and dispatch matching rules. |
| `GET` | `/api/v1/intelligence/overview` | Compute current operational counts, department workload, permitted member workload, and evidence-backed findings from tenant-scoped records. |
| `GET` | `/api/v1/intelligence/reports` | Return a live, tenant/department-scoped operational snapshot suitable for reporting and CSV export; current counts are not represented as a time trend. |
| `POST` | `/api/v1/intelligence/assistant` | Answer supported operational questions from the caller's live scoped records, including a timestamp and bounded evidence references; unsupported questions receive guidance rather than a fabricated answer. |
| `GET` | `/api/v1/intelligence/digital-twin/:workflowId` | Read the currently published workflow graph with up to 500 real execution records and measured node timing for the preceding 90 days. |
| `GET` | `/api/v1/intelligence/simulations` | List paginated, tenant/department-scoped saved what-if scenarios (employees see only their own). |
| `POST` | `/api/v1/intelligence/simulations` | Save an evidence-based hypothetical projection for a published workflow version using bounded task-time, approval-wait, and weekly-volume assumptions. |
| `GET` | `/api/v1/intelligence/process-mining/overview` | Compute process mining KPIs, completion trends, and slowest activities over a bounded window (default 90d, max 365d, 500 executions). |
| `GET` | `/api/v1/intelligence/process-mining/discovery` | Reconstruct observed activity nodes, transitions, repeated/skipped steps, and half-window period comparison. |
| `GET` | `/api/v1/intelligence/process-mining/variants` | Group executions by workflow, exact version, and observed path signature with completion and duration metrics. |
| `GET` | `/api/v1/intelligence/process-mining/bottlenecks` | Detect slow or failure-prone activities against the workflow activity median baseline (requires >= 2 timing samples). |
| `GET` | `/api/v1/intelligence/process-mining/conformance` | Compare each execution against its exact `WorkflowVersion` definition to identify deviations and failures. |
| `GET` | `/api/v1/intelligence/process-mining/executions` | Paginated execution explorer returning standardized timelines of actual and derived events. |
| `GET` | `/api/v1/intelligence/process-mining/recommendations` | Generate deterministic, evidence-backed process improvement recommendations requiring human approval. |
| `GET` | `/api/v1/intelligence/dependency-graph` | Build a bounded, tenant/department-scoped organizational dependency graph with entity-type, department, and search filters. |
| `GET` | `/api/v1/intelligence/dependency-graph/impact/:nodeId` | Run bounded upstream/downstream impact analysis for a scoped entity node. |

JSON errors use `{ "error": { "code", "message", "requestId" } }`. Unexpected 5xx details are not returned to callers. Requests receive an `X-Request-Id` header. The API applies Helmet, explicit origin CORS, JSON body limits, and rate limiting before routes.

Protected tenant context is resolved from the authenticated user plus `X-Organization-Id`; a client-supplied organization ID is never sufficient access. Department and member queries for managers are further constrained to the membership's authorized `departmentIds`. Related role, department, parent-department, and manager references are validated against the active organization. Pagination is limited to 100 records per request. Mutating requests with cookies require an allowed origin. Production cookies are Secure, HttpOnly, SameSite=None for the separate Vercel/Render origins; local cookies use SameSite=Strict. The API applies per-IP sign-in/registration throttling and rejects unknown authentication fields.

Task creation validates project/department/assignee ownership in the active tenant. Managers can manage tasks within their assigned departments; employees can only change the status of tasks assigned to their own active membership. Project and task history is retained through soft archival. Socket.IO remains an event transport; REST resources remain the source of truth.

Workflow operations require `workflows:read`, `workflows:manage`, or `workflows:execute` as appropriate. Manager/HOD workflow queries are constrained to assigned departments. Approval nodes create persisted requests and leave the workflow running at the approval node; final approval resumes it, while rejection or cancellation fails that run safely. Approval levels are sequential, and any active approver assigned at a level may decide it. Request changes keep the workflow paused until requester resubmission. Cycles, unreachable nodes, arbitrary expressions, unsupported node/edge types, and unbounded context are rejected. Published versions are immutable and each execution records its exact version and per-node outcome.

Approval reads are limited to requesters, assigned approvers, and authorized organization approvers; decisions require `approvals:decide` and the authenticated membership must be assigned to the active level. Manager/HOD requests and actions are scoped to assigned departments. Automation management requires `automations:manage`; rules and all action references are constrained to their organization/department. Supported triggers are task created/completed/overdue, approval approved/rejected, and workflow completed. Conditions are limited to allow-listed fields and scalar operators; actions are task create/status/assignment, recipient notification, or starting a published workflow. Automation events have unique rule/event keys, task creation is unique per log action, generated events do not re-trigger rules, and failed actions stop with persisted details. Overdue scans are explicitly requested by an authorized user (there is no background scheduler in this phase).

Operational intelligence requires `intelligence:read`. The endpoint is read-only and calculates results at request time; it does not persist assessments or infer missing data. Task signals use actual open tasks, with overdue determined by a due date before the request time, stale determined by no update in seven days, and unassigned determined by a missing assignee. A task signal is labelled high at five or more matching records and medium below that; failed workflow runs are high, failed automation runs medium, and pending approvals low. Failed workflow and automation runs cover the preceding 30 days. Member-level workload requires `members:manage`; users without it receive no team-member workload rows. Pending approvals are department-scoped for managers and limited to the caller's requests/active assignments otherwise. Findings include up to 12 matching record references and a deterministic review prompt; there is no composite risk score, SLA assumption, or AI-generated conclusion.

Reports are current snapshots of the same intelligence service output, so scope and evidence rules are shared with the dashboard. CSV export is generated by the browser from the returned report; no scheduled or historical analytics snapshots are implied. The operational assistant accepts a bounded question and maps supported topics to known metrics and findings. It is evidence-grounded deterministic Q&A, not an external LLM integration; unsupported intents return the supported topic list. Both endpoints require authenticated tenant context and `intelligence:read`.

Personal profile settings are account-scoped rather than organization-scoped. The profile API can update only `displayName` and the allow-listed `preferences.theme`; account email, organization ID, role, and membership cannot be changed through it. Theme preference is stored on the global user record and returned in the authenticated session.

The workflow digital twin requires both `intelligence:read` and `workflows:read`; it is based on the currently published immutable version and its actual executions from the prior 90 days (maximum 500 recent records). Timing is computed only from persisted start/completion timestamps. What-if scenarios require completed executions with timing evidence and accept a task-node time reduction of 0–50%, assumed approval-stage reduction of 0–24 hours, and an explicitly assumed weekly run volume of 1–10,000. Approval-node timing covers the entire node lifecycle; reviewer queue delay is not isolated. The result uses sample averages, caps saved time at observed cycle/stage duration, and stores the source workflow version, assumptions, measured baseline and projection; it never changes a workflow, task, approval, or execution. Projections are scenarios, not forecasts or quality/outcome claims.

