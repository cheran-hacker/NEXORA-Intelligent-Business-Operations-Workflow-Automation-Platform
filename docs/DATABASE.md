# NEXORA database foundation

MongoDB Atlas is the planned production database; Mongoose owns schema validation, references, timestamps, and indexes. The application creates records only through authorized user actions; it does not seed users, sample work, or demo organizations.

Planned tenant collections:

| Collection | Purpose |
|---|---|
| `organizations`, `users`, `memberships`, `roles` | Organization configuration, global identity, tenant membership, and permission definitions. Organization settings include time zone/locale; user preferences store an allow-listed light/dark/purple theme; organization slug, normalized user email, and `(organizationId, userId)` membership pairs are unique. Authentication/organization models and tenant-scoped custom roles are implemented. |
| `departments`, `projects`, `tasks`, `taskHistories` | Organization structure, operational work, and append-oriented task changes. Departments have tenant-scoped codes, hierarchy references, manager membership, and organization-leading indexes. Projects and tasks require organization/department references; task updates append actor/action/change snapshots to `taskHistories`. Project/task deletion is soft archival so task history is retained. |
| `workflows` | Tenant- and department-scoped workflow identity, lifecycle status, draft pointer, published version pointer, and version counter. |
| `workflowVersions` | Draft/published graph snapshots with node and edge configuration, validation status/errors, and publication actor/time. A unique tenant/workflow/version index and a partial unique draft index protect numbering and the single-draft rule. Service and model middleware prohibit editing or deleting published snapshots. |
| `workflowExecutions` | Tenant-scoped run status, exact published version, triggering membership, safe JSON input, current node, append-style node outcomes, safe failure details, and idempotency key. A compound unique index makes a membership's retry key unique within its organization. |
| `approvalRequests` | Department-scoped approval request, requester, optional workflow execution/node reference, sequential approver membership levels, active approvers, lifecycle state, revision, timestamps, and bounded automation-origin depth. Compound tenant/department/status/requester/active-approver indexes support private inbox and submitted views; workflow request references are unique per execution/node. |
| `approvalActions` | Append-oriented submitted, approved, rejected, changes-requested, resubmitted, and cancelled actions with actor, level, revision, comment, and timestamp. Indexed by organization/request/time. |
| `automationRules` | Department-scoped trigger, allow-listed scalar conditions, bounded action configurations, enabled state, creator/updater memberships, and timestamps. Indexed by tenant/department/enabled/trigger. |
| `automationLogs` | Persisted trigger snapshot, idempotency key, execution status, retry attempt, ordered action outcomes, safe failure text, and timestamps. Unique `(organizationId, ruleId, idempotencyKey)` prevents duplicate event processing. |
| `decisionSimulations` | A user-saved what-if scenario, tenant/department/workflow/published-version references, explicit bounded assumptions, measured source sample/baseline and calculated hypothetical projection. Indexed by tenant/department, tenant/workflow, and tenant/creator with creation time. No live operations are mutated. |
| `activityLogs`, `notifications` | Tenant-scoped audit events and recipient notifications. Notifications are implemented with recipient/tenant compound indexes and privacy-scoped reads. |
| `invitations` | Hashed one-time token, target email, role/departments, creator membership, acceptance state, and expiry TTL. Implemented; raw tokens are only returned at invitation creation and the hash is excluded from normal reads. |
| `frictionAssessments`, `riskAssessments`, `analyticsSnapshots` | Planned persisted assessments/snapshots. The current operational intelligence endpoint computes live, read-only evidence from existing tenant records and does not create these documents. |
| `sessions` | Hashed refresh-session values, user reference, expiry, and revocation state; TTL index removes expired records. Implemented for the authentication foundation. |

Tenant-owned records include `organizationId`; compound indexes lead with that key. Domain services verify tenant ownership for related references, not rely on ObjectId validity alone. Department deletion is blocked while memberships, child departments, or unexpired invitations reference it. Projects cannot change department while tasks reference them or be archived while active tasks remain. Workflow task records additionally retain `workflowExecutionId` and `workflowNodeId`; a partial unique index prevents one execution from creating duplicate tasks for the same node when safely retried.

Workflow graphs are bounded to 100 nodes and 300 edges. Graphs are validated for unique node IDs, supported node/edge types, valid connections, one Start node, at least one End node, reachability, and acyclicity. Only the active draft is mutated; publishing snapshots its graph and makes that version immutable. Execution records keep their version reference after later publications or workflow archival.

Approval requests preserve each decision in `approvalActions`; active step membership IDs are stored in a queryable array so inbox filtering remains tenant-private. Only the active sequential level can decide. Workflow request indexes pin one request to each execution node. `automationDepth` is an internal bounded field, not user-supplied workflow input.

Automation runs are idempotent per rule/event, persist each completed action before proceeding, and resume only incomplete actions on retry. Task records store an optional `(automationLogId, automationActionIndex)` pair under a tenant-scoped unique partial index so a crash after task creation cannot create another task for the same action. Automation-generated events have depth one and are not dispatched back into the rules engine. Overdue task scans are limited to 500 records per invocation; a scheduler is not included.

Digital-twin observations read the selected workflow's current published `workflowVersion` and up to 500 execution records from the prior 90 days. Simulations retain that immutable version ID, measured execution sample, assumptions, baseline and projection in `decisionSimulations`; they do not represent workflow executions and create no task, approval, or automation records.

Reports and assistant responses are computed on demand from the existing operational collections; no report snapshot, prompt transcript, or generated assistant output is stored. The assistant uses supported topic matching to return scoped counts and source references, and user profile settings remain on the global `users` collection with no organization-specific copies.

Process Mining queries `workflows`, `workflowVersions`, `workflowExecutions`, `tasks`, `taskHistories`, `approvalRequests`, and `approvalActions` using existing tenant-leading compound indexes (`organizationId` + `workflowId`/`createdAt`, `workflowExecutionId`, `taskId`, `requestId`), capped at 500 executions per analysis. `schedulerLocks` coordinates distributed overdue-task scheduler leases via a unique `name` index.

`tasks` includes a backward-compatible `dependsOnTaskIds` array (indexed by `(organizationId, dependsOnTaskIds)`, defaulting to `[]`) validated against self-references and circular task chains on creation and update.

