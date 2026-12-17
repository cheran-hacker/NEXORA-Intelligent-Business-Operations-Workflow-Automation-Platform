import test from "node:test";
import assert from "node:assert/strict";
import { createDigitalTwinService } from "../src/modules/intelligence/digitalTwin.js";

const organizationId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const departmentId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const workflowId = "cccccccccccccccccccccccc";
const versionId = "dddddddddddddddddddddddd";
const memberId = "eeeeeeeeeeeeeeeeeeeeeeee";
const now = new Date("2026-06-15T12:00:00.000Z");
const start = new Date("2026-06-15T10:00:00.000Z");
const mid = new Date("2026-06-15T10:30:00.000Z");
const end = new Date("2026-06-15T11:00:00.000Z");

function chain(value) {
  return {
    sort() { return this; },
    limit() { return this; },
    select() { return this; },
    skip() { return this; },
    populate() { return this; },
    lean: async () => value,
  };
}

function tenant(permissions = ["intelligence:read", "workflows:read"]) {
  return {
    organizationId,
    membership: { _id: memberId, departmentIds: [departmentId] },
    role: { name: "Manager / HOD", permissions },
  };
}

function fixture({ executions, createSimulation } = {}) {
  const workflowFilter = [];
  const executionFilter = [];
  const simulationFilter = [];
  const workflow = {
    _id: workflowId,
    organizationId,
    departmentId,
    name: "Purchase approval",
    status: "published",
    currentPublishedVersionId: versionId,
    archivedAt: null,
  };
  const version = {
    _id: versionId,
    organizationId,
    workflowId,
    version: 3,
    status: "published",
    nodes: [
      { id: "start", type: "start", data: { label: "Start" } },
      { id: "task-a", type: "task", data: { label: "Review request" } },
      { id: "approval-a", type: "approval", data: { label: "Manager approval" } },
      { id: "end", type: "end", data: { label: "Complete" } },
    ],
    edges: [{ id: "a", source: "start", target: "task-a" }],
  };
  const rows = executions || [{
    _id: "run-a",
    organizationId,
    workflowId,
    workflowVersionId: versionId,
    executionStatus: "completed",
    startedAt: start,
    completedAt: end,
    createdAt: now,
    nodeExecutionHistory: [
      { nodeId: "task-a", nodeType: "task", status: "completed", startedAt: start, completedAt: mid },
      { nodeId: "approval-a", nodeType: "approval", status: "completed", startedAt: mid, completedAt: end },
    ],
  }, {
    _id: "run-b",
    organizationId,
    workflowId,
    workflowVersionId: versionId,
    executionStatus: "failed",
    startedAt: start,
    completedAt: null,
    createdAt: now,
    nodeExecutionHistory: [
      { nodeId: "task-a", nodeType: "task", status: "failed", startedAt: start, completedAt: null },
    ],
  }];
  const models = {
    Workflow: {
      findOne(filter) {
        workflowFilter.push(filter);
        const departmentIds = filter.departmentId?.$in;
        const inScope = String(filter.organizationId) === organizationId
          && (!departmentIds || departmentIds.some((id) => String(id) === departmentId));
        return { lean: async () => inScope ? workflow : null };
      },
    },
    WorkflowVersion: {
      findOne: (filter) => {
        assert.equal(String(filter._id), versionId);
        return { lean: async () => version };
      },
    },
    WorkflowExecution: {
      find(filter) {
        executionFilter.push(filter);
        return chain(rows);
      },
    },
    DecisionSimulation: {
      create: async (document) => {
        createSimulation?.(document);
        return { _id: "simulation-a", ...document, toObject() { return { _id: this._id, ...document }; } };
      },
      find(filter) {
        simulationFilter.push(filter);
        return chain([]);
      },
      countDocuments: async () => 0,
    },
  };
  return {
    service: createDigitalTwinService({ models, clock: () => now }),
    workflowFilter,
    executionFilter,
    simulationFilter,
  };
}

test("digital twin uses the published version and real scoped execution timing", async () => {
  const { service, workflowFilter, executionFilter } = fixture();
  const twin = await service.twin(tenant(), workflowId);

  assert.equal(twin.workflow.publishedVersion, 3);
  assert.equal(twin.sample.executions, 2);
  assert.equal(twin.metrics.completedExecutionCount, 1);
  assert.equal(twin.metrics.averageCycleTimeMs, 60 * 60 * 1000);
  assert.equal(twin.metrics.averageTaskTimeMs, 30 * 60 * 1000);
  assert.equal(twin.metrics.averageApprovalWaitMs, 30 * 60 * 1000);
  assert.equal(twin.nodes.find((node) => node.nodeId === "task-a").failures, 1);
  assert.equal(twin.nodes.find((node) => node.nodeId === "task-a").sampleCount, 1);
  assert.equal(String(workflowFilter[0].organizationId), organizationId);
  assert.deepEqual(workflowFilter[0].departmentId.$in, [departmentId]);
  assert.equal(String(executionFilter[0].workflowVersionId), versionId);
  assert.equal(executionFilter[0].createdAt.$gte.getTime(), now.getTime() - 90 * 24 * 60 * 60 * 1000);
});

test("what-if projections use measured timings and persist inputs and source version", async () => {
  let saved;
  const { service } = fixture({ createSimulation: (document) => { saved = document; } });
  const simulation = await service.simulate(tenant(), {
    workflowId,
    name: "Reduce review waiting",
    taskTimeReductionPercent: 20,
    approvalWaitReductionHours: 0.1,
    expectedWeeklyRuns: 10,
  });

  assert.equal(String(saved.organizationId), organizationId);
  assert.equal(String(saved.workflowVersionId), versionId);
  assert.equal(saved.baseline.measuredExecutionCount, 1);
  assert.equal(saved.projection.estimatedTimeSavedPerRunMs, 720000);
  assert.equal(saved.projection.estimatedWeeklyHoursSaved, 2);
  assert.equal(simulation._id, "simulation-a");
});

test("simulation rejects unsupported assumptions and needs measured completed runs", async () => {
  const { service } = fixture();
  await assert.rejects(() => service.simulate(tenant(), {
    workflowId,
    name: "Unsafe override",
    taskTimeReductionPercent: 80,
    approvalWaitReductionHours: 0,
    expectedWeeklyRuns: 10,
    organizationId,
  }), { code: "INVALID_SIMULATION_INPUT" });

  const empty = fixture({ executions: [] });
  await assert.rejects(() => empty.service.simulate(tenant(), {
    workflowId,
    name: "No evidence",
    taskTimeReductionPercent: 10,
    approvalWaitReductionHours: 1,
    expectedWeeklyRuns: 10,
  }), { code: "INSUFFICIENT_EXECUTION_EVIDENCE" });
});

test("digital twin enforces permission and HOD department scope", async () => {
  const { service, workflowFilter } = fixture();
  await assert.rejects(() => service.twin(tenant(["intelligence:read"]), workflowId), { code: "FORBIDDEN" });
  await assert.rejects(() => service.twin({
    organizationId,
    membership: { _id: memberId, departmentIds: [] },
    role: { name: "Manager / HOD", permissions: ["intelligence:read", "workflows:read"] },
  }, workflowId), { code: "WORKFLOW_NOT_FOUND" });
  assert.deepEqual(workflowFilter[0].departmentId.$in, []);
});

test("employee simulation history is limited to the caller and tenant department", async () => {
  const { service, simulationFilter } = fixture();
  const employee = tenant(["intelligence:read"]);
  await service.listSimulations(employee, { page: "1", limit: "10" });

  assert.equal(String(simulationFilter[0].organizationId), organizationId);
  assert.deepEqual(simulationFilter[0].departmentId.$in, [departmentId]);
  assert.equal(String(simulationFilter[0].createdByMembershipId), memberId);
});
