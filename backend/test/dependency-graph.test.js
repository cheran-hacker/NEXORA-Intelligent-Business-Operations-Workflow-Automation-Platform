import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { errorHandler } from "../src/middleware/errors.js";
import { createIntelligenceRouter } from "../src/modules/intelligence/routes.js";
import { createDependencyGraphService } from "../src/modules/intelligence/dependencyGraph.js";
import { createTaskService } from "../src/modules/tasks/service.js";

const orgA = "aaaaaaaaaaaaaaaaaaaaaaaa";
const orgB = "bbbbbbbbbbbbbbbbbbbbbbbb";
const deptA1 = "111111111111111111111111";
const deptA2 = "222222222222222222222222";
const projA1 = "333333333333333333333333";
const taskA1 = "444444444444444444444444";
const taskA2 = "555555555555555555555555";
const taskA3 = "666666666666666666666666";
const wfA1 = "777777777777777777777777";
const execA1 = "888888888888888888888888";
const appA1 = "999999999999999999999999";
const memberA1 = "101010101010101010101010";

function query(value) {
  const resolved = () => (typeof value === "function" ? value() : value);
  return {
    populate() { return this; },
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
  departments = [],
  projects = [],
  tasks = [],
  workflows = [],
  executions = [],
  approvals = [],
  rules = [],
  memberships = [],
} = {}) {
  const models = {
    Department: {
      find(selector = {}) {
        return query(() => departments.filter((d) => {
          if (String(d.organizationId) !== String(selector.organizationId)) return false;
          if (selector._id?.$in && !selector._id.$in.map(String).includes(String(d._id))) return false;
          if (typeof selector._id === "string" && String(d._id) !== selector._id) return false;
          return true;
        }));
      },
    },
    Project: {
      find(selector = {}) {
        return query(() => projects.filter((p) =>
          String(p.organizationId) === String(selector.organizationId)
          && (!selector.departmentId?.$in || selector.departmentId.$in.map(String).includes(String(p.departmentId)))));
      },
    },
    Task: {
      find(selector = {}) {
        return query(() => tasks.filter((t) => {
          if (String(t.organizationId) !== String(selector.organizationId)) return false;
          if (selector._id?.$in && !selector._id.$in.map(String).includes(String(t._id))) return false;
          if (selector.departmentId?.$in && !selector.departmentId.$in.map(String).includes(String(t.departmentId))) return false;
          return true;
        }));
      },
      findOne(selector = {}) {
        return query(() => tasks.find((t) =>
          String(t._id) === String(selector._id)
          && String(t.organizationId) === String(selector.organizationId)) || null);
      },
    },
    Workflow: {
      find(selector = {}) {
        return query(() => workflows.filter((w) =>
          String(w.organizationId) === String(selector.organizationId)
          && (!selector.departmentId?.$in || selector.departmentId.$in.map(String).includes(String(w.departmentId)))));
      },
    },
    WorkflowExecution: {
      find(selector = {}) {
        return query(() => executions.filter((e) =>
          String(e.organizationId) === String(selector.organizationId)
          && (!selector.workflowId?.$in || selector.workflowId.$in.map(String).includes(String(e.workflowId)))));
      },
    },
    ApprovalRequest: {
      find(selector = {}) {
        return query(() => approvals.filter((a) =>
          String(a.organizationId) === String(selector.organizationId)
          && (!selector.departmentId?.$in || selector.departmentId.$in.map(String).includes(String(a.departmentId)))));
      },
    },
    AutomationRule: {
      find(selector = {}) {
        return query(() => rules.filter((r) =>
          String(r.organizationId) === String(selector.organizationId)
          && (!selector.departmentId?.$in || selector.departmentId.$in.map(String).includes(String(r.departmentId)))));
      },
    },
    Membership: {
      find(selector = {}) {
        return query(() => memberships.filter((m) => String(m.organizationId) === String(selector.organizationId)));
      },
    },
  };
  return { models };
}

function makeTenant({ orgId = orgA, permissions = ["intelligence:read", "organization:manage", "members:manage"], departmentIds = [deptA1] } = {}) {
  return {
    organizationId: orgId,
    organization: { name: "Example Org", type: "company" },
    membership: { _id: memberA1, departmentIds },
    role: { name: "Admin", permissions },
  };
}

test("dependency graph builds verified relationships, detects blocked tasks, computes critical path, and runs impact analysis", async () => {
  const now = new Date("2026-06-15T12:00:00.000Z");
  const day = (d) => new Date(now.getTime() + d * 86_400_000);

  const fixture = createFixture({
    departments: [
      { _id: deptA1, organizationId: orgA, name: "Engineering", code: "ENG" },
      { _id: deptA2, organizationId: orgA, name: "Finance", code: "FIN" },
    ],
    projects: [{ _id: projA1, organizationId: orgA, departmentId: deptA1, name: "Core Upgrade", status: "in_progress" }],
    tasks: [
      { _id: taskA1, organizationId: orgA, projectId: projA1, departmentId: deptA1, title: "Design Schema", status: "in_progress", priority: "high", createdAt: day(0), dueDate: day(2), dependsOnTaskIds: [], workflowExecutionId: execA1 },
      { _id: taskA2, organizationId: orgA, projectId: projA1, departmentId: deptA1, title: "Build API", status: "todo", priority: "high", createdAt: day(0), dueDate: day(5), dependsOnTaskIds: [taskA1] },
      { _id: taskA3, organizationId: orgA, projectId: projA1, departmentId: deptA2, title: "Budget Signoff", status: "todo", priority: "medium", createdAt: day(0), dueDate: day(6), dependsOnTaskIds: [taskA2] },
    ],
    workflows: [{ _id: wfA1, organizationId: orgA, departmentId: deptA1, name: "Release Flow", status: "published" }],
    executions: [{ _id: execA1, organizationId: orgA, workflowId: wfA1, executionStatus: "running" }],
    approvals: [{ _id: appA1, organizationId: orgA, departmentId: deptA2, title: "Release Approval", workflowExecutionId: execA1, status: "pending" }],
    memberships: [{ _id: memberA1, organizationId: orgA, userId: { displayName: "Alice" }, departmentIds: [deptA1], status: "active" }],
  });

  const service = createDependencyGraphService({ models: fixture.models, clock: () => now });
  const result = await service.graph(makeTenant());

  assert.ok(result.summary.nodeCount >= 7);
  assert.equal(result.summary.explicitTaskDependencyCount, 2);
  assert.equal(result.summary.blockedTaskCount, 2); // taskA2 waiting on taskA1, taskA3 waiting on taskA2
  assert.equal(result.summary.crossDepartmentCount >= 1, true);
  assert.equal(result.summary.circularDependencyCount, 0);
  assert.equal(result.criticalPath.available, true);
  assert.equal(result.criticalPath.path.length, 3);

  const impact = await service.impact(makeTenant(), `task:${taskA1}`);
  assert.equal(impact.impact.dependentTasks.length, 2);
  assert.equal(impact.impact.affectedDepartmentIds.length, 2);
  assert.ok(impact.impact.explanation.includes("Design Schema"));
});

test("dependency graph detects cycles, respects empty orgs, privacy, department scope, and large limits", async () => {
  const now = new Date("2026-06-15T12:00:00.000Z");
  const emptyService = createDependencyGraphService({ models: createFixture().models, clock: () => now });
  const empty = await emptyService.graph(makeTenant());
  assert.equal(empty.nodes.length, 1); // Organization root only
  assert.equal(empty.criticalPath.available, false);

  const manyTasks = Array.from({ length: 310 }, (_, i) => ({
    _id: `t-${i}`,
    organizationId: orgA,
    projectId: projA1,
    departmentId: deptA1,
    title: `Task ${i}`,
    status: "todo",
    dependsOnTaskIds: [],
  }));
  const fixture = createFixture({
    departments: [
      { _id: deptA1, organizationId: orgA, name: "Eng", code: "ENG" },
      { _id: deptA2, organizationId: orgA, name: "Fin", code: "FIN" },
    ],
    projects: [{ _id: projA1, organizationId: orgA, departmentId: deptA1, name: "P1", status: "planned" }],
    tasks: [
      { _id: taskA1, organizationId: orgA, projectId: projA1, departmentId: deptA1, title: "A", status: "todo", dependsOnTaskIds: [taskA2] },
      { _id: taskA2, organizationId: orgA, projectId: projA1, departmentId: deptA1, title: "B", status: "todo", dependsOnTaskIds: [taskA1] },
      ...manyTasks,
    ],
    memberships: [{ _id: memberA1, organizationId: orgA, userId: { displayName: "Secret Member" }, departmentIds: [deptA1], status: "active" }],
  });

  const service = createDependencyGraphService({ models: fixture.models, clock: () => now });

  // Non-member-manager must NOT see member nodes
  const limited = await service.graph(makeTenant({ permissions: ["intelligence:read"], departmentIds: [deptA1] }));
  assert.equal(limited.nodes.some((n) => n.entityType === "member"), false);
  assert.equal(limited.nodes.some((n) => n.entityType === "department" && n.entityId === deptA2), false);
  assert.equal(limited.summary.circularDependencyCount >= 1, true);
  assert.equal(limited.criticalPath.available, false);
  assert.ok(limited.nodes.filter((n) => n.entityType === "task").length <= 300);

  // Invalid queries and missing node impact
  await assert.rejects(() => service.graph(makeTenant(), { entityTypes: "invalid_type" }), (e) => e.code === "INVALID_FILTER");
  await assert.rejects(() => service.impact(makeTenant(), "bad"), (e) => e.code === "INVALID_NODE_ID");
  await assert.rejects(() => service.impact(makeTenant(), `task:${orgB}`), (e) => e.code === "NODE_NOT_FOUND");
});

test("task service rejects self-dependencies and circular task dependencies", async () => {
  const tasks = [
    { _id: taskA1, organizationId: orgA, departmentId: deptA1, dependsOnTaskIds: [], status: "todo", version: 0 },
    { _id: taskA2, organizationId: orgA, departmentId: deptA1, dependsOnTaskIds: [taskA1], status: "todo", version: 0 },
  ];
  const models = {
    Task: {
      findOne(selector) {
        return query(tasks.find((t) => String(t._id) === String(selector._id) && String(t.organizationId) === String(selector.organizationId)) || null);
      },
      find(selector) {
        return query(tasks.filter((t) => selector._id.$in.map(String).includes(String(t._id))));
      },
    },
    Project: { findOne: () => query(null) },
    Membership: { findOne: () => query(null) },
    Role: { findOne: () => query(null) },
    TaskHistory: { create: async () => ({}) },
    Notification: { create: async () => ({}) },
  };
  const taskService = createTaskService({ models });
  const tenant = makeTenant({ permissions: ["projects:manage", "tasks:manage", "organization:manage"] });

  await assert.rejects(
    () => taskService.update(tenant, taskA1, { dependsOnTaskIds: [taskA1] }),
    (err) => err.code === "CIRCULAR_TASK_DEPENDENCY",
  );
  await assert.rejects(
    () => taskService.update(tenant, taskA1, { dependsOnTaskIds: [taskA2] }),
    (err) => err.code === "CIRCULAR_TASK_DEPENDENCY",
  );
});

test("dependency graph HTTP routes enforce intelligence:read and tenant context", async () => {
  async function withGraphRouter(permissions, run) {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.auth = { user: { _id: memberA1 } }; next(); });
    app.use("/api/v1/intelligence", createIntelligenceRouter({
      config: { sessionSecret: "a".repeat(40) },
      models: {
        Membership: {
          findOne() {
            return {
              populate() { return this; },
              then(resolve) {
                resolve({
                  _id: memberA1,
                  organizationId: { _id: orgA, name: "Org A" },
                  roleId: { name: "Custom", permissions },
                  departmentIds: [deptA1],
                });
              },
            };
          },
        },
      },
      dependencyGraphService: createDependencyGraphService({ models: createFixture().models }),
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

  await withGraphRouter(["intelligence:read"], async (baseUrl) => {
    const res = await fetch(`${baseUrl}/dependency-graph`, { headers: { "X-Organization-Id": orgA } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.nodes.length, 1);
  });

  await withGraphRouter([], async (baseUrl) => {
    const res = await fetch(`${baseUrl}/dependency-graph`, { headers: { "X-Organization-Id": orgA } });
    assert.equal(res.status, 403);
  });
});
