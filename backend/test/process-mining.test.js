import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { errorHandler } from "../src/middleware/errors.js";
import { createIntelligenceRouter } from "../src/modules/intelligence/routes.js";
import { createProcessMiningService } from "../src/modules/intelligence/processMining.js";

const orgA = "aaaaaaaaaaaaaaaaaaaaaaaa";
const orgB = "bbbbbbbbbbbbbbbbbbbbbbbb";
const deptA1 = "111111111111111111111111";
const deptA2 = "222222222222222222222222";
const wfA1 = "333333333333333333333333";
const wfA2 = "444444444444444444444444";
const wfB1 = "555555555555555555555555";
const verA1v1 = "666666666666666666666666";
const verA1v2 = "777777777777777777777777";
const memberId = "888888888888888888888888";

function query(value) {
  const resolved = () => (typeof value === "function" ? value() : value);
  return {
    select() { return this; },
    sort() { return this; },
    limit(n) {
      const base = resolved;
      return query(() => {
        const items = base();
        return Array.isArray(items) ? items.slice(0, n) : items;
      });
    },
    lean: async () => resolved(),
    then(resolve, reject) { return Promise.resolve(resolved()).then(resolve, reject); },
  };
}

function createFixture({
  workflows = [],
  versions = [],
  executions = [],
  tasks = [],
  taskHistories = [],
  approvals = [],
  approvalActions = [],
} = {}) {
  const models = {
    Workflow: {
      find(selector = {}) {
        return query(() => workflows.filter((w) => {
          if (selector.organizationId && String(w.organizationId) !== String(selector.organizationId)) return false;
          if (selector._id && String(w._id) !== String(selector._id)) return false;
          if (selector.departmentId?.$in && !selector.departmentId.$in.map(String).includes(String(w.departmentId))) return false;
          if (typeof selector.departmentId === "string" && String(w.departmentId) !== selector.departmentId) return false;
          return true;
        }));
      },
    },
    WorkflowVersion: {
      find(selector = {}) {
        return query(() => versions.filter((v) =>
          (!selector.organizationId || String(v.organizationId) === String(selector.organizationId))
          && (!selector._id?.$in || selector._id.$in.map(String).includes(String(v._id)))));
      },
    },
    WorkflowExecution: {
      find(selector = {}) {
        return query(() => executions.filter((e) => {
          if (selector.organizationId && String(e.organizationId) !== String(selector.organizationId)) return false;
          if (selector.workflowId?.$in && !selector.workflowId.$in.map(String).includes(String(e.workflowId))) return false;
          if (selector.workflowVersionId && String(e.workflowVersionId) !== String(selector.workflowVersionId)) return false;
          if (selector.executionStatus && e.executionStatus !== selector.executionStatus) return false;
          return true;
        }));
      },
    },
    Task: {
      find(selector = {}) {
        return query(() => tasks.filter((t) =>
          String(t.organizationId) === String(selector.organizationId)
          && (!selector.workflowExecutionId?.$in || selector.workflowExecutionId.$in.map(String).includes(String(t.workflowExecutionId)))));
      },
    },
    TaskHistory: {
      find(selector = {}) {
        return query(() => taskHistories.filter((h) =>
          String(h.organizationId) === String(selector.organizationId)
          && (!selector.taskId?.$in || selector.taskId.$in.map(String).includes(String(h.taskId)))));
      },
    },
    ApprovalRequest: {
      find(selector = {}) {
        return query(() => approvals.filter((a) =>
          String(a.organizationId) === String(selector.organizationId)
          && (!selector.workflowExecutionId?.$in || selector.workflowExecutionId.$in.map(String).includes(String(a.workflowExecutionId)))));
      },
    },
    ApprovalAction: {
      find(selector = {}) {
        return query(() => approvalActions.filter((a) =>
          String(a.organizationId) === String(selector.organizationId)
          && (!selector.requestId?.$in || selector.requestId.$in.map(String).includes(String(a.requestId)))));
      },
    },
  };
  return { models };
}

function makeTenant({ orgId = orgA, permissions = ["intelligence:read", "workflows:read", "organization:manage"], departmentIds = [deptA1] } = {}) {
  return {
    organizationId: orgId,
    membership: { _id: memberId, departmentIds },
    role: { name: "Admin", permissions },
  };
}

test("process mining reconstructs ordered events, variants, bottlenecks, conformance, and recommendations", async () => {
  const now = new Date("2026-06-15T12:00:00.000Z");
  const t = (min) => new Date(now.getTime() - (120 - min) * 60_000);

  const fixture = createFixture({
    workflows: [
      { _id: wfA1, organizationId: orgA, departmentId: deptA1, name: "Procurement Flow", status: "published", archivedAt: null },
    ],
    versions: [
      {
        _id: verA1v1,
        organizationId: orgA,
        workflowId: wfA1,
        version: 1,
        status: "published",
        nodes: [
          { id: "n-start", type: "start", data: { label: "Start" } },
          { id: "n-task", type: "task", data: { label: "Prepare PO" } },
          { id: "n-app", type: "approval", data: { label: "Finance Approval" } },
          { id: "n-end", type: "end", data: { label: "End" } },
        ],
        edges: [
          { source: "n-start", target: "n-task" },
          { source: "n-task", target: "n-app" },
          { source: "n-app", target: "n-end" },
        ],
      },
      {
        _id: verA1v2,
        organizationId: orgA,
        workflowId: wfA1,
        version: 2,
        status: "published",
        nodes: [
          { id: "n-start", type: "start", data: { label: "Start" } },
          { id: "n-extra", type: "task", data: { label: "Extra Audit" } },
          { id: "n-end", type: "end", data: { label: "End" } },
        ],
        edges: [{ source: "n-start", target: "n-extra" }, { source: "n-extra", target: "n-end" }],
      },
    ],
    executions: [
      {
        _id: "exec-1",
        organizationId: orgA,
        workflowId: wfA1,
        workflowVersionId: verA1v1,
        executionStatus: "completed",
        startedAt: t(0),
        completedAt: t(50),
        createdAt: t(0),
        nodeExecutionHistory: [
          { nodeId: "n-start", nodeType: "start", attempt: 1, status: "completed", startedAt: t(0), completedAt: t(1) },
          { nodeId: "n-task", nodeType: "task", attempt: 1, status: "completed", startedAt: t(1), completedAt: t(6) },
          { nodeId: "n-app", nodeType: "approval", attempt: 1, status: "completed", startedAt: t(6), completedAt: t(49) },
          { nodeId: "n-end", nodeType: "end", attempt: 1, status: "completed", startedAt: t(49), completedAt: t(50) },
        ],
      },
      {
        _id: "exec-2",
        organizationId: orgA,
        workflowId: wfA1,
        workflowVersionId: verA1v1,
        executionStatus: "completed",
        startedAt: t(60),
        completedAt: t(110),
        createdAt: t(60),
        nodeExecutionHistory: [
          { nodeId: "n-start", nodeType: "start", attempt: 1, status: "completed", startedAt: t(60), completedAt: t(61) },
          { nodeId: "n-task", nodeType: "task", attempt: 1, status: "completed", startedAt: t(61), completedAt: t(66) },
          { nodeId: "n-app", nodeType: "approval", attempt: 1, status: "completed", startedAt: t(66), completedAt: t(80) },
          { nodeId: "n-app", nodeType: "approval", attempt: 2, status: "completed", startedAt: t(80), completedAt: t(109) },
          { nodeId: "n-end", nodeType: "end", attempt: 1, status: "completed", startedAt: t(109), completedAt: t(110) },
        ],
      },
    ],
    tasks: [
      { _id: "task-1", organizationId: orgA, workflowExecutionId: "exec-1", workflowNodeId: "n-task", title: "Prepare PO", status: "done" },
    ],
    taskHistories: [
      { _id: "th-1", organizationId: orgA, taskId: "task-1", action: "created", changes: [], createdAt: t(1) },
      { _id: "th-2", organizationId: orgA, taskId: "task-1", action: "status_changed", changes: [{ field: "status", from: "todo", to: "done" }], createdAt: t(6) },
    ],
    approvals: [
      { _id: "app-2", organizationId: orgA, departmentId: deptA1, workflowExecutionId: "exec-2", workflowNodeId: "n-app", title: "Finance Approval", status: "approved", revision: 2 },
    ],
    approvalActions: [
      { _id: "aa-1", organizationId: orgA, requestId: "app-2", action: "submitted", createdAt: t(66) },
      { _id: "aa-2", organizationId: orgA, requestId: "app-2", action: "changes_requested", createdAt: t(80) },
      { _id: "aa-3", organizationId: orgA, requestId: "app-2", action: "approved", createdAt: t(109) },
    ],
  });

  const service = createProcessMiningService({ models: fixture.models, clock: () => now });
  const tenant = makeTenant();

  const overview = await service.overview(tenant);
  assert.equal(overview.sample.analyzedExecutions, 2);
  assert.equal(overview.sample.completedExecutions, 2);
  assert.equal(overview.sample.completionRatePercent, 100);
  assert.equal(overview.sample.bottleneckCount, 1);

  const variants = await service.variants(tenant);
  assert.equal(variants.variants.length, 2);
  assert.equal(variants.variants.some((v) => v.hasRepeatedSteps), true);

  const bottlenecks = await service.bottlenecks(tenant);
  assert.equal(bottlenecks.bottlenecks.length, 1);
  assert.equal(bottlenecks.bottlenecks[0].nodeId, "n-app");

  // Conformance must compare against verA1v1 (used during execution), NOT verA1v2
  const conformance = await service.conformance(tenant);
  assert.equal(conformance.conformantCount, 1);
  assert.equal(conformance.deviatingCount, 1);
  assert.deepEqual(conformance.deviations[0].repeatedActivities, ["n-app"]);

  const executions = await service.executions(tenant, { page: "1", limit: "1" });
  assert.equal(executions.items.length, 1);
  assert.equal(executions.pagination.total, 2);
  assert.equal(executions.pagination.pages, 2);

  const recs = await service.recommendations(tenant);
  assert.ok(recs.recommendations.length >= 1);
  assert.equal(recs.recommendations[0].requiresHumanApproval, true);
});

test("process mining handles missing timestamps, incomplete executions, and empty orgs honestly", async () => {
  const now = new Date("2026-06-15T12:00:00.000Z");
  const emptyService = createProcessMiningService({ models: createFixture().models, clock: () => now });
  const emptyOverview = await emptyService.overview(makeTenant());
  assert.equal(emptyOverview.sample.analyzedExecutions, 0);
  assert.equal(emptyOverview.sample.averageDurationMs, 0);
  assert.equal(emptyOverview.topVariant, null);

  const fixture = createFixture({
    workflows: [{ _id: wfA1, organizationId: orgA, departmentId: deptA1, name: "Flow", status: "published", archivedAt: null }],
    versions: [{ _id: verA1v1, organizationId: orgA, workflowId: wfA1, version: 1, status: "published", nodes: [{ id: "n-1", type: "task", data: { label: "Step 1" } }], edges: [] }],
    executions: [{
      _id: "exec-incomplete",
      organizationId: orgA,
      workflowId: wfA1,
      workflowVersionId: verA1v1,
      executionStatus: "running",
      createdAt: now,
      startedAt: null,
      completedAt: null,
      nodeExecutionHistory: [
        { nodeId: "n-1", nodeType: "task", attempt: 1, status: "running", startedAt: null, completedAt: null },
      ],
    }],
  });
  const service = createProcessMiningService({ models: fixture.models, clock: () => now });
  const overview = await service.overview(makeTenant());
  assert.equal(overview.sample.inProgressExecutions, 1);
  assert.equal(overview.sample.averageDurationMs, 0);
  const bottlenecks = await service.bottlenecks(makeTenant());
  assert.equal(bottlenecks.bottlenecks.length, 0);
});

test("process mining enforces tenant isolation, department restrictions, permissions, and bounded 500-run cap", async () => {
  const now = new Date("2026-06-15T12:00:00.000Z");
  const manyExecs = Array.from({ length: 505 }, (_, i) => ({
    _id: `exec-${i}`,
    organizationId: orgA,
    workflowId: wfA1,
    workflowVersionId: verA1v1,
    executionStatus: "completed",
    createdAt: now,
    startedAt: now,
    completedAt: now,
    nodeExecutionHistory: [],
  }));
  const fixture = createFixture({
    workflows: [
      { _id: wfA1, organizationId: orgA, departmentId: deptA1, name: "Dept 1 Flow", status: "published", archivedAt: null },
      { _id: wfA2, organizationId: orgA, departmentId: deptA2, name: "Dept 2 Flow", status: "published", archivedAt: null },
      { _id: wfB1, organizationId: orgB, departmentId: deptA1, name: "Org B Flow", status: "published", archivedAt: null },
    ],
    versions: [{ _id: verA1v1, organizationId: orgA, workflowId: wfA1, version: 1, status: "published", nodes: [], edges: [] }],
    executions: [
      ...manyExecs,
      { _id: "exec-dept2", organizationId: orgA, workflowId: wfA2, workflowVersionId: verA1v1, executionStatus: "completed", createdAt: now, nodeExecutionHistory: [] },
      { _id: "exec-orgB", organizationId: orgB, workflowId: wfB1, workflowVersionId: verA1v1, executionStatus: "completed", createdAt: now, nodeExecutionHistory: [] },
    ],
  });

  const service = createProcessMiningService({ models: fixture.models, clock: () => now });

  // Permission enforcement
  await assert.rejects(() => service.overview(makeTenant({ permissions: ["workflows:read"] })), (err) => err.code === "FORBIDDEN");

  // Invalid filters
  await assert.rejects(() => service.overview(makeTenant(), { workflowId: "bad-id" }), (err) => err.code === "INVALID_FILTER");
  await assert.rejects(() => service.overview(makeTenant(), { status: "bogus" }), (err) => err.code === "INVALID_FILTER");
  await assert.rejects(() => service.overview(makeTenant(), { from: "2026-06-10", to: "2026-06-01" }), (err) => err.code === "INVALID_DATE_RANGE");

  // Department-restricted manager cannot see deptA2
  const dept2Overview = await service.overview(makeTenant({ permissions: ["intelligence:read", "workflows:read"], departmentIds: [deptA1] }), { departmentId: deptA2 });
  assert.equal(dept2Overview.sample.analyzedExecutions, 0);

  // Bounded 500-execution cap on large dataset
  const capped = await service.overview(makeTenant());
  assert.equal(capped.sample.analyzedExecutions, 500);
  assert.equal(capped.sample.sampleCapped, true);

  // Org B isolation
  const orgBOverview = await service.overview(makeTenant({ orgId: orgB }));
  assert.equal(orgBOverview.sample.analyzedExecutions, 1);
});

test("process mining HTTP routes enforce intelligence:read and tenant context", async () => {
  async function withMiningRouter(permissions, run) {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.auth = { user: { _id: memberId } }; next(); });
    app.use("/api/v1/intelligence", createIntelligenceRouter({
      config: { sessionSecret: "a".repeat(40) },
      models: {
        Membership: {
          findOne() {
            return {
              populate() { return this; },
              then(resolve) {
                resolve({
                  _id: memberId,
                  organizationId: { _id: orgA, name: "Org A" },
                  roleId: { name: "Custom", permissions },
                  departmentIds: [deptA1],
                });
              },
            };
          },
        },
      },
      processMiningService: createProcessMiningService({ models: createFixture().models }),
      authenticateUser: (_req, _res, next) => next(),
    }));
    app.use(errorHandler);
    const server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    try {
      await run(`http://127.0.0.1:${server.address().port}/api/v1/intelligence`);
    } finally {
      await new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
    }
  }

  await withMiningRouter(["intelligence:read", "workflows:read"], async (baseUrl) => {
    const res = await fetch(`${baseUrl}/process-mining/overview`, { headers: { "X-Organization-Id": orgA } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.sample.analyzedExecutions, 0);
  });

  await withMiningRouter([], async (baseUrl) => {
    const res = await fetch(`${baseUrl}/process-mining/overview`, { headers: { "X-Organization-Id": orgA } });
    assert.equal(res.status, 403);
  });
});
