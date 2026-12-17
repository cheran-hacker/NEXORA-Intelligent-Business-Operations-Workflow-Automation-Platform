import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createWorkflowRouter } from "../src/modules/workflows/routes.js";
import { createWorkflowService } from "../src/modules/workflows/service.js";
import { createTaskService } from "../src/modules/tasks/service.js";
import { validateExecutionContext, validateWorkflowGraph, evaluateCondition } from "../src/modules/workflows/validation.js";
import { errorHandler } from "../src/middleware/errors.js";

const userId = "0123456789abcdef01234567";
const organizationA = "fedcba987654321001234567";
const organizationB = "fedcba987654321001234568";
const memberId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const departmentId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const projectId = "cccccccccccccccccccccccc";
const workflowId = "dddddddddddddddddddddddd";
const versionId = "eeeeeeeeeeeeeeeeeeeeeeee";
const executionId = "ffffffffffffffffffffffff";

function queryResult(value) {
  const resolved = () => typeof value === "function" ? value() : value;
  return {
    populate() { return this; },
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    select() { return this; },
    session() { return this; },
    lean: async () => resolved(),
    then(resolve, reject) { return Promise.resolve(resolved()).then(resolve, reject); },
  };
}

function node(id, type, config = {}) {
  return { id, type, position: { x: 0, y: 0 }, data: { label: id, config } };
}

function edge(id, source, target, sourceHandle = "out") {
  return { id, source, sourceHandle, target, targetHandle: "in", type: "smoothstep" };
}

function simpleGraph() {
  return {
    nodes: [
      node("start", "start"),
      node("task", "task", {
        title: "Review request",
        projectId,
        assignment: { type: "member", membershipId: memberId },
        priority: "high",
      }),
      node("end", "end"),
    ],
    edges: [edge("start-task", "start", "task"), edge("task-end", "task", "end")],
  };
}

function workflowTenant(permissions = ["workflows:read", "workflows:manage", "workflows:execute"], departments = [departmentId]) {
  return {
    organizationId: organizationA,
    membership: { _id: memberId, departmentIds: departments },
    role: { name: "Manager / HOD", permissions },
  };
}

function executionModels({ nodes = simpleGraph().nodes, edges = simpleGraph().edges, taskService } = {}) {
  const workflow = {
    _id: workflowId,
    organizationId: organizationA,
    departmentId,
    status: "published",
    currentPublishedVersion: 1,
    currentPublishedVersionId: versionId,
    draftVersionId: null,
    archivedAt: null,
  };
  const version = {
    _id: versionId,
    organizationId: organizationA,
    workflowId,
    version: 1,
    status: "published",
    nodes,
    edges,
  };
  const versions = new Map([[versionId, version]]);
  let execution = null;
  const models = {
    Workflow: {
      findOne: (selector) => queryResult(
        selector._id === workflowId && selector.organizationId === organizationA && selector.archivedAt === null
          ? workflow
          : null,
      ),
    },
    WorkflowVersion: {
      findOne: (selector) => queryResult([...versions.values()].find((item) =>
        (!selector._id || item._id === selector._id)
        && (!selector.workflowId || item.workflowId === selector.workflowId)
        && (!selector.organizationId || item.organizationId === selector.organizationId)
        && (!selector.status || item.status === selector.status)) || null),
    },
    WorkflowExecution: {
      findOne: (selector) => queryResult(execution && Object.entries(selector).every(([key, value]) => {
        const actual = key.includes(".")
          ? key.split(".").reduce((result, part) => result?.[part], execution)
          : execution[key];
        return String(actual) === String(value);
      }) ? structuredClone(execution) : null),
      create: async (record) => {
        execution = { _id: executionId, ...record };
        return structuredClone(execution);
      },
      findOneAndUpdate: (selector, update) => queryResult(() => {
        if (!execution || execution._id !== selector._id || execution.organizationId !== selector.organizationId) return null;
        if (selector.executionStatus && execution.executionStatus !== selector.executionStatus) return null;
        if (selector["errorDetails.retryable"] && execution.errorDetails?.retryable !== selector["errorDetails.retryable"]) return null;
        Object.assign(execution, update.$set);
        return structuredClone(execution);
      }),
    },
    Project: {
      findOne: (selector) => queryResult(
        selector._id === projectId && selector.organizationId === organizationA
          && (selector.departmentId === departmentId || selector.departmentId?.$in?.includes(departmentId))
          ? { _id: projectId }
          : null,
      ),
    },
    Membership: {
      findOne: (selector) => queryResult(
        selector._id === memberId && selector.organizationId === organizationA && selector.status === "active"
          ? { _id: memberId, roleId: { permissions: ["tasks:read", "approvals:decide"] } }
          : null,
      ),
    },
  };
  return {
    models,
    workflow,
    version,
    addVersion(item) { versions.set(item._id, item); },
    getExecution: () => execution,
    taskService,
  };
}

function workflowMemoryModels() {
  const state = { workflow: null, versions: [] };
  const matches = (record, selector) => Boolean(record) && Object.entries(selector).every(([key, value]) => {
    if (key === "departmentId" && value?.$in) return value.$in.map(String).includes(String(record.departmentId));
    const actual = record[key];
    if (actual == null || value == null) return actual === value;
    return String(actual) === String(value);
  });
  return {
    state,
    models: {
      Department: { findOne: (selector) => queryResult(
        selector._id === departmentId || selector._id?.$in?.includes(departmentId) ? { _id: departmentId } : null,
      ) },
      Project: { findOne: () => queryResult(null) },
      Membership: { findOne: () => queryResult(null) },
      Workflow: {
        create: async (record) => { state.workflow = { _id: workflowId, archivedAt: null, ...record }; return state.workflow; },
        findOne: (selector) => queryResult(matches(state.workflow, selector) ? state.workflow : null),
        findOneAndUpdate: (selector, update) => queryResult(() => {
          if (!matches(state.workflow, selector)) return null;
          if (update.$inc) {
            for (const [field, amount] of Object.entries(update.$inc)) state.workflow[field] = (state.workflow[field] || 0) + amount;
          }
          Object.assign(state.workflow, update.$set || {});
          return state.workflow;
        }),
        deleteOne: async () => ({ deletedCount: 1 }),
      },
      WorkflowVersion: {
        create: async (record) => {
          const version = { ...record, _id: record._id || `version-${record.version}` };
          state.versions.push(version);
          return version;
        },
        findOne: (selector) => queryResult(state.versions.find((version) => matches(version, selector)) || null),
        findOneAndUpdate: (selector, update) => queryResult(() => {
          const version = state.versions.find((item) => matches(item, selector));
          if (!version) return null;
          Object.assign(version, update.$set || {});
          return version;
        }),
      },
      WorkflowExecution: { countDocuments: async () => 0 },
    },
  };
}

function tenantMembership(permissions) {
  return {
    _id: memberId,
    organizationId: { _id: organizationA, name: "Tenant A", type: "company" },
    roleId: { name: "Manager / HOD", permissions },
    departmentIds: [departmentId],
    status: "active",
  };
}

async function withWorkflowRouter({ permissions, workflowModel = {}, versionModel = {}, executionModel = {} }, run) {
  const membershipModel = {
    findOne(selector) {
      assert.equal(selector.userId, userId);
      return {
        populate() { return this; },
        then(resolve) { resolve(selector.organizationId === organizationA ? tenantMembership(permissions) : null); },
      };
    },
  };
  const models = {
    Department: {},
    Membership: membershipModel,
    Notification: {},
    Project: {},
    Role: {},
    Session: {},
    Task: {},
    TaskHistory: {},
    User: {},
    Workflow: workflowModel,
    WorkflowVersion: versionModel,
    WorkflowExecution: executionModel,
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.auth = { user: { _id: userId } }; next(); });
  app.use("/api/v1/workflows", createWorkflowRouter({
    config: { sessionSecret: "a".repeat(40) },
    models,
    authenticateUser: (_req, _res, next) => next(),
  }));
  app.use(errorHandler);
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}/api/v1/workflows`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("workflow validation accepts a connected start, task, and end graph", () => {
  const graph = simpleGraph();
  assert.deepEqual(validateWorkflowGraph(graph.nodes, graph.edges), { valid: true, errors: [] });
});

test("workflow validation rejects cycles, unreachable nodes, and invalid condition paths", () => {
  const cyclic = {
    nodes: [node("start", "start"), node("task", "task", { title: "Do work", projectId, assignment: { type: "member", membershipId: memberId } }), node("end", "end")],
    edges: [edge("start-task", "start", "task"), edge("task-end", "task", "end"), edge("end-task", "end", "task")],
  };
  const result = validateWorkflowGraph(cyclic.nodes, cyclic.edges);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((item) => item.code === "WORKFLOW_CYCLE"));
  assert.ok(result.errors.some((item) => item.code === "END_HAS_OUTPUT"));

  const conditionNodes = [
    node("start", "start"),
    node("condition", "condition", { field: "input.approved", operator: "equals", value: true }),
    node("yes", "end"),
    node("no", "end"),
    node("orphan", "end"),
  ];
  const conditionEdges = [
    edge("start-condition", "start", "condition"),
    edge("condition-yes", "condition", "yes", "true"),
    edge("condition-no", "condition", "no", "false"),
  ];
  const conditionResult = validateWorkflowGraph(conditionNodes, conditionEdges);
  assert.ok(conditionResult.errors.some((item) => item.code === "UNREACHABLE_NODE" && item.nodeId === "orphan"));
});

test("workflow conditions evaluate only supported scalar operators and safe context paths", () => {
  assert.equal(evaluateCondition({ field: "input.score", operator: "greater_than", value: 5 }, { score: 8 }), true);
  assert.equal(evaluateCondition({ field: "input.approved", operator: "equals", value: true }, { approved: false }), false);
  assert.throws(() => evaluateCondition({ field: "input.__proto__.polluted", operator: "equals", value: true }, {}));
  assert.throws(() => evaluateCondition({ field: "input.score", operator: "greater_than", value: 5 }, { score: "8" }));
});

test("workflow execution context rejects unsafe, oversized, and non-JSON values", () => {
  assert.deepEqual(validateExecutionContext({ request: { amount: 25 } }), { request: { amount: 25 } });
  assert.throws(() => validateExecutionContext({ value: Number.POSITIVE_INFINITY }));
  assert.throws(() => validateExecutionContext({ value: "x".repeat(2001) }));
  const unsafe = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.throws(() => validateExecutionContext(unsafe));
});

test("workflow creation persists tenant ownership, department scope, and initial version one", async () => {
  let workflowRecord;
  let versionRecord;
  const service = createWorkflowService({
    models: {
      Department: { findOne: () => queryResult({ _id: departmentId }) },
      Workflow: {
        create: async (record) => { workflowRecord = { _id: workflowId, ...record }; return workflowRecord; },
        findOne: (selector) => queryResult(selector._id === workflowId ? workflowRecord : null),
      },
      WorkflowVersion: {
        create: async (record) => { versionRecord = { ...record }; return versionRecord; },
        findOne: (selector) => queryResult(String(selector._id) === String(versionRecord?._id) ? versionRecord : null),
      },
    },
  });
  const result = await service.create(workflowTenant(), {
    name: "Faculty Review",
    description: "Route faculty requests",
    departmentId,
  });
  assert.equal(workflowRecord.organizationId, organizationA);
  assert.equal(workflowRecord.departmentId, departmentId);
  assert.equal(workflowRecord.currentPublishedVersion, null);
  assert.equal(versionRecord.version, 1);
  assert.equal(versionRecord.status, "draft");
  assert.equal(String(result.draft._id), String(versionRecord._id));
});

test("workflow creation rejects users without workflow-management permission", async () => {
  let created = false;
  const service = createWorkflowService({
    models: { Workflow: { create: async () => { created = true; } } },
  });
  await assert.rejects(
    service.create(workflowTenant(["workflows:read"]), { name: "No access", departmentId }),
    (error) => error.status === 403,
  );
  assert.equal(created, false);
});

test("publishing snapshots immutable versions and allocates the next draft version", async () => {
  const memory = workflowMemoryModels();
  const service = createWorkflowService({ models: memory.models, clock: () => new Date("2026-01-01T00:00:00Z") });
  const created = await service.create(workflowTenant(), {
    name: "Request Review",
    departmentId,
  });
  const firstVersionId = String(created.draft._id);
  const firstGraph = structuredClone(created.draft.nodes);

  const publication = await service.publish(workflowTenant(), workflowId);
  assert.equal(publication.version.version, 1);
  assert.equal(publication.version.status, "published");
  assert.equal(memory.state.workflow.currentPublishedVersion, 1);
  assert.equal(memory.state.workflow.draftVersionId, null);

  const editedNodes = firstGraph.map((item) => item.id === "start"
    ? { ...item, data: { ...item.data, label: "Request received" } }
    : item);
  const secondDraft = await service.saveDraft(workflowTenant(), workflowId, {
    nodes: editedNodes,
    edges: created.draft.edges,
  });
  assert.equal(secondDraft.draft.version, 2);
  assert.notEqual(String(secondDraft.draft._id), firstVersionId);
  assert.equal(memory.state.versions.find((item) => String(item._id) === firstVersionId).status, "published");
  assert.equal(memory.state.versions.find((item) => String(item._id) === firstVersionId).nodes[0].data.label, "Start");
  assert.deepEqual(memory.state.versions.map((item) => item.version), [1, 2]);
});

test("workflow validation reports foreign project and member references without publishing", async () => {
  const graph = simpleGraph();
  let storedValidation;
  const workflow = {
    _id: workflowId,
    organizationId: organizationA,
    departmentId,
    archivedAt: null,
    draftVersionId: versionId,
  };
  const draft = { _id: versionId, workflowId, organizationId: organizationA, status: "draft", nodes: graph.nodes, edges: graph.edges };
  const service = createWorkflowService({
    models: {
      Workflow: { findOne: () => queryResult(workflow) },
      WorkflowVersion: {
        findOne: () => queryResult(draft),
        findOneAndUpdate: (_filter, update) => {
          storedValidation = update.$set;
          return queryResult({ ...draft, ...update.$set });
        },
      },
      Project: { findOne: () => queryResult(null) },
      Membership: { findOne: () => queryResult(null) },
    },
  });
  const validation = await service.validate(workflowTenant(), workflowId);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((item) => item.code === "TASK_PROJECT_OUT_OF_SCOPE"));
  assert.equal(storedValidation.validationStatus, "invalid");
  assert.ok(storedValidation.validationErrors.some((item) => item.code === "ASSIGNEE_OUT_OF_SCOPE"));
});

test("workflow execution is version-pinned, creates tasks through the task service, and is idempotent", async () => {
  const graph = simpleGraph();
  let taskCreates = 0;
  const taskService = {
    async createFromWorkflow(_tenant, values, reference) {
      taskCreates += 1;
      assert.equal(values.projectId, projectId);
      assert.deepEqual(reference, { executionId, nodeId: "task", automationDepth: 0 });
      return { _id: "111111111111111111111111" };
    },
  };
  const fixture = executionModels({ ...graph, taskService });
  const service = createWorkflowService({ models: fixture.models, taskService });
  const request = { versionId, context: {}, idempotencyKey: "request-key-0001" };
  const completed = await service.execute(workflowTenant(), workflowId, request);
  assert.equal(completed.executionStatus, "completed");
  assert.equal(completed.workflowVersionId, versionId);
  assert.equal(completed.nodeExecutionHistory.length, 3);
  const retry = await service.execute(workflowTenant(), workflowId, request);
  assert.equal(retry.executionStatus, "completed");
  assert.equal(taskCreates, 1);
});

test("workflow conditions route only the matching branch", async () => {
  const nodes = [
    node("start", "start"),
    node("condition", "condition", { field: "input.amount", operator: "greater_than", value: 10 }),
    node("large", "end"),
    node("small", "end"),
  ];
  const edges = [
    edge("start-condition", "start", "condition"),
    edge("condition-large", "condition", "large", "true"),
    edge("condition-small", "condition", "small", "false"),
  ];
  const fixture = executionModels({ nodes, edges });
  const service = createWorkflowService({ models: fixture.models });
  const completed = await service.execute(workflowTenant(), workflowId, {
    context: { amount: 15 },
    idempotencyKey: "condition-run-001",
  });
  assert.equal(completed.executionStatus, "completed");
  assert.deepEqual(
    fixture.getExecution().nodeExecutionHistory.map((item) => item.nodeId),
    ["start", "condition", "large"],
  );
});

test("workflow approval nodes pause with a persisted request and resume after approval", async () => {
  const nodes = [
    node("start", "start"),
    node("approval", "approval", { title: "Approve request", approver: { type: "member", membershipId: memberId } }),
    node("end", "end"),
  ];
  const edges = [edge("start-approval", "start", "approval"), edge("approval-end", "approval", "end")];
  const fixture = executionModels({ nodes, edges });
  fixture.models.Membership.findOne = (selector) => queryResult(
    selector._id === memberId && selector.organizationId === organizationA
      ? { _id: memberId, roleId: { permissions: ["approvals:decide"] } }
      : null,
  );
  let createdApproval;
  const service = createWorkflowService({
    models: fixture.models,
    approvalService: {
      async createFromWorkflow(_tenant, values, reference) {
        createdApproval = { _id: "121212121212121212121212", ...reference, values };
        return createdApproval;
      },
    },
  });
  const execution = await service.execute(workflowTenant(), workflowId, {
    context: {},
    idempotencyKey: "approval-run-001",
  });
  assert.equal(execution.executionStatus, "running");
  assert.equal(execution.currentNodeId, "approval");
  assert.equal(execution.nodeExecutionHistory.find((item) => item.nodeId === "approval").status, "pending");
  assert.equal(execution.nodeExecutionHistory.find((item) => item.nodeId === "approval").result.approvalRequestId, createdApproval._id);
  const resumed = await service.resumeAfterApproval(workflowTenant(), {
    executionId,
    nodeId: "approval",
    requestId: createdApproval._id,
    decision: "approved",
  });
  assert.equal(resumed.executionStatus, "completed");
  assert.equal(resumed.nodeExecutionHistory.find((item) => item.nodeId === "approval").status, "completed");
});

test("failed transient workflow nodes can be retried without creating a second task", async () => {
  const graph = simpleGraph();
  let attempts = 0;
  const taskService = {
    async createFromWorkflow() {
      attempts += 1;
      if (attempts === 1) throw new Error("database detail must not be exposed");
      return { _id: "111111111111111111111111" };
    },
  };
  const fixture = executionModels({ ...graph, taskService });
  const service = createWorkflowService({ models: fixture.models, taskService });
  const failed = await service.execute(workflowTenant(), workflowId, {
    context: {},
    idempotencyKey: "retry-run-0001",
  });
  assert.equal(failed.executionStatus, "failed");
  assert.equal(failed.errorDetails.retryable, true);
  assert.equal(failed.errorDetails.message, "The workflow step failed. Contact an administrator.");
  const completed = await service.retryExecution(workflowTenant(), executionId);
  assert.equal(completed.executionStatus, "completed");
  assert.deepEqual(completed.nodeExecutionHistory.filter((item) => item.nodeId === "task").map((item) => item.status), ["failed", "completed"]);
  assert.deepEqual(completed.nodeExecutionHistory.filter((item) => item.nodeId === "task").map((item) => item.attempt), [1, 2]);
  assert.equal(attempts, 2);
});

test("workflow executions reject cross-tenant workflow references and conflicting idempotency keys", async () => {
  const graph = simpleGraph();
  const fixture = executionModels({ ...graph });
  const taskService = { createFromWorkflow: async () => ({ _id: "111111111111111111111111" }) };
  const service = createWorkflowService({ models: fixture.models, taskService });
  await assert.rejects(
    service.execute({ ...workflowTenant(), organizationId: organizationB }, workflowId, {
      context: {},
      idempotencyKey: "cross-tenant-01",
    }),
    (error) => error.code === "WORKFLOW_NOT_FOUND",
  );

  const created = await service.execute(workflowTenant(), workflowId, {
    context: {},
    idempotencyKey: "tenant-key-0001",
  });
  assert.equal(created.executionStatus, "completed");
  fixture.addVersion({
    ...fixture.version,
    _id: "999999999999999999999999",
    version: 2,
  });
  await assert.rejects(
    service.execute(workflowTenant(), workflowId, {
      versionId: "999999999999999999999999",
      context: {},
      idempotencyKey: "tenant-key-0001",
    }),
    (error) => error.code === "IDEMPOTENCY_KEY_REUSED",
  );
});

test("task service creates workflow tasks only in tenant scope and reuses the same node task", async () => {
  let storedTask;
  let createCount = 0;
  const service = createTaskService({
    models: {
      Project: {
        findOne: (selector) => queryResult(
          selector.organizationId === organizationA && selector._id === projectId ? { _id: projectId, departmentId } : null,
        ),
      },
      Membership: {
        findOne: (selector) => queryResult(
          selector.organizationId === organizationA && selector._id === memberId && selector.departmentIds === departmentId
            ? { _id: memberId }
            : null,
        ),
      },
      Task: {
        findOne: (selector) => queryResult(
          storedTask && selector.organizationId === organizationA
            && selector.workflowExecutionId === executionId && selector.workflowNodeId === "task"
            ? storedTask
            : null,
        ),
        create: async (record) => {
          createCount += 1;
          storedTask = { _id: "111111111111111111111111", ...record };
          return storedTask;
        },
      },
      TaskHistory: { create: async () => ({}) },
      Notification: { create: async () => ({}) },
    },
  });
  const tenant = workflowTenant(["workflows:execute"]);
  const values = {
    projectId,
    title: "Create a real task",
    assignedToMembershipId: memberId,
  };
  const first = await service.createFromWorkflow(tenant, values, { executionId, nodeId: "task" });
  const second = await service.createFromWorkflow(tenant, values, { executionId, nodeId: "task" });
  assert.equal(first._id, second._id);
  assert.equal(storedTask.organizationId, organizationA);
  assert.equal(storedTask.workflowExecutionId, executionId);
  assert.equal(createCount, 1);
});

test("workflow reads are tenant-scoped and publishing is permission-checked by the API", async () => {
  let queriedOrganization;
  let versionUpdated = false;
  await withWorkflowRouter({
    permissions: ["workflows:read"],
    workflowModel: {
      find(selector) {
        queriedOrganization = selector.organizationId;
        return {
          populate() { return this; },
          sort() { return this; },
          skip() { return this; },
          limit() { return this; },
          lean: async () => [],
        };
      },
      countDocuments: async () => 0,
    },
    versionModel: { findOneAndUpdate: () => { versionUpdated = true; } },
  }, async (baseUrl) => {
    const listResponse = await fetch(baseUrl, { headers: { "X-Organization-Id": organizationA } });
    assert.equal(listResponse.status, 200);
    assert.equal(queriedOrganization, organizationA);

    const tenantResponse = await fetch(baseUrl, { headers: { "X-Organization-Id": organizationB } });
    assert.equal(tenantResponse.status, 404);
    assert.equal(versionUpdated, false);

    const publishResponse = await fetch(`${baseUrl}/${workflowId}/publish`, {
      method: "POST",
      headers: { "X-Organization-Id": organizationA },
    });
    assert.equal(publishResponse.status, 403);
    assert.equal(versionUpdated, false);

    const executeResponse = await fetch(`${baseUrl}/${workflowId}/execute`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Organization-Id": organizationA,
        "Idempotency-Key": "unauthorized-run",
      },
      body: JSON.stringify({ context: {} }),
    });
    assert.equal(executeResponse.status, 403);
  });
});
