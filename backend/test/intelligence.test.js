import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { errorHandler } from "../src/middleware/errors.js";
import { createIntelligenceRouter } from "../src/modules/intelligence/routes.js";
import { createIntelligenceService } from "../src/modules/intelligence/service.js";

const organizationId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const departmentId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const memberId = "cccccccccccccccccccccccc";

function queryResult(value) {
  return {
    sort() { return this; },
    limit() { return this; },
    select() { return this; },
    populate() { return this; },
    lean: async () => value,
  };
}

function makeModels({ includeEvidence = true } = {}) {
  const taskFilters = [];
  const aggregateFilters = [];
  const approvalFilters = [];
  const workflowFilters = [];
  const task = {
    aggregate(pipeline) {
      const filter = pipeline[0].$match;
      aggregateFilters.push(filter);
      if (pipeline[1].$group._id === "$departmentId") {
        return Promise.resolve([{
          _id: departmentId,
          openTasks: 3,
          overdueTasks: 1,
          staleTasks: 1,
          unassignedTasks: 1,
        }]);
      }
      return Promise.resolve([{
        _id: { departmentId, membershipId: memberId },
        openTasks: 2,
        overdueTasks: 1,
        staleTasks: 1,
      }]);
    },
    find(filter) {
      taskFilters.push(filter);
      if (!includeEvidence) return queryResult([]);
      if (filter.dueDate) return queryResult([{ _id: "task-overdue", departmentId, title: "Budget review", status: "todo", priority: "high", dueDate: new Date("2026-01-01"), updatedAt: new Date("2026-01-01") }]);
      if (filter.updatedAt) return queryResult([{ _id: "task-stale", departmentId, title: "Policy review", status: "in_progress", priority: "medium", dueDate: null, updatedAt: new Date("2026-01-01") }]);
      if (filter.assignedToMembershipId === null) return queryResult([{ _id: "task-unassigned", departmentId, title: "Unowned task", status: "todo", priority: "low", dueDate: null, updatedAt: new Date("2026-06-01") }]);
      return queryResult([]);
    },
  };
  const models = {
    Task: task,
    Department: { find: () => queryResult([{ _id: departmentId, name: "Operations", code: "OPS" }]) },
    ApprovalRequest: {
      aggregate: (pipeline) => {
        approvalFilters.push(pipeline[0].$match);
        return Promise.resolve([{ _id: departmentId, pendingApprovals: 1 }]);
      },
      find: () => queryResult(includeEvidence ? [{ _id: "approval-1", departmentId, title: "Purchase approval", createdAt: new Date("2026-06-01") }] : []),
    },
    AutomationLog: {
      aggregate: () => Promise.resolve([{ _id: departmentId, failedRuns: 1 }]),
      find: () => queryResult(includeEvidence ? [{ _id: "automation-1", departmentId, triggerEvent: "task.created", errorDetails: "Action failed", createdAt: new Date("2026-06-02") }] : []),
    },
    Workflow: {
      find: (filter) => {
        workflowFilters.push(filter);
        return queryResult([{ _id: "workflow-1", departmentId, name: "Purchase review" }]);
      },
    },
    WorkflowExecution: {
      aggregate: () => Promise.resolve([{ _id: "workflow-1", failedRuns: 1 }]),
      find: () => queryResult(includeEvidence ? [{ _id: "run-1", workflowId: "workflow-1", currentNodeId: "approval", errorDetails: { message: "Approval service unavailable" }, createdAt: new Date("2026-06-03") }] : []),
    },
    Membership: {
      find: () => queryResult([{ _id: memberId, userId: { displayName: "A. Member" } }]),
    },
  };
  return { models, taskFilters, aggregateFilters, approvalFilters, workflowFilters };
}

function managerTenant() {
  return {
    organizationId,
    membership: { _id: memberId, departmentIds: [departmentId] },
    role: {
      name: "Manager / HOD",
      permissions: ["organization:read", "intelligence:read", "members:manage", "projects:manage", "approvals:manage", "automations:manage", "workflows:read"],
    },
  };
}

test("intelligence overview derives findings and workload from scoped operational evidence", async () => {
  const { models, aggregateFilters, taskFilters, workflowFilters } = makeModels();
  const service = createIntelligenceService({ models, clock: () => new Date("2026-06-10T12:00:00Z") });

  const overview = await service.overview(managerTenant());

  assert.deepEqual(overview.summary, {
    openTasks: 3,
    overdueTasks: 1,
    staleTasks: 1,
    unassignedTasks: 1,
    pendingApprovals: 1,
    failedWorkflowRuns: 1,
    failedAutomationRuns: 1,
  });
  assert.deepEqual(overview.findings.map((item) => item.id), [
    "overdue-tasks",
    "stale-tasks",
    "unassigned-tasks",
    "pending-approvals",
    "failed-workflows",
    "failed-automations",
  ]);
  assert.equal(overview.findings.find((item) => item.id === "overdue-tasks").evidence[0].id, "task-overdue");
  assert.equal(overview.findings.find((item) => item.id === "unassigned-tasks").evidence[0].id, "task-unassigned");
  assert.deepEqual(overview.workforce, [{
    membershipId: memberId,
    name: "A. Member",
    departmentId,
    departmentName: "Operations",
    openTasks: 2,
    overdueTasks: 1,
    staleTasks: 1,
  }]);
  assert.ok(aggregateFilters.every((filter) => String(filter.organizationId) === organizationId));
  assert.ok(aggregateFilters.some((filter) => filter.departmentId?.$in?.includes(departmentId)));
  assert.ok(taskFilters.every((filter) => String(filter.organizationId) === organizationId));
  assert.equal(workflowFilters[0].departmentId.$in[0], departmentId);
});

test("empty organization data produces no fabricated counts or findings", async () => {
  const { models } = makeModels({ includeEvidence: false });
  models.Task.aggregate = async () => [];
  models.ApprovalRequest.aggregate = async () => [];
  models.AutomationLog.aggregate = async () => [];
  models.Workflow.find = () => queryResult([]);
  const overview = await createIntelligenceService({
    models,
    clock: () => new Date("2026-06-10T12:00:00Z"),
  }).overview(managerTenant());

  assert.deepEqual(overview.summary, {
    openTasks: 0,
    overdueTasks: 0,
    staleTasks: 0,
    unassignedTasks: 0,
    pendingApprovals: 0,
    failedWorkflowRuns: 0,
    failedAutomationRuns: 0,
  });
  assert.deepEqual(overview.findings, []);
  assert.deepEqual(overview.workforce, []);
});

test("reports expose an explicitly labelled snapshot from the same authorized operational data", async () => {
  const { models } = makeModels();
  const report = await createIntelligenceService({
    models,
    clock: () => new Date("2026-06-10T12:00:00Z"),
  }).report(managerTenant());

  assert.equal(report.basis, "current_snapshot");
  assert.equal(report.generatedAt.toISOString(), "2026-06-10T12:00:00.000Z");
  assert.equal(report.summary.openTasks, 3);
  assert.equal(report.departments[0].name, "Operations");
  assert.equal(report.findings[0].evidence[0].id, "task-overdue");
});

test("reports distinguish restricted failure metrics from actual zero counts", async () => {
  const { models } = makeModels();
  const tenant = {
    organizationId,
    membership: { _id: memberId, departmentIds: [departmentId] },
    role: { name: "Custom member", permissions: ["intelligence:read", "workflows:read"] },
  };
  const report = await createIntelligenceService({ models }).report(tenant);

  assert.equal(report.workflowFailuresAvailable, true);
  assert.equal(report.automationFailuresAvailable, false);
  assert.equal(report.summary.failedWorkflowRuns, 1);
  assert.equal(report.summary.failedAutomationRuns, null);
  assert.equal(report.departments[0].failedAutomationRuns, null);
  const answer = await createIntelligenceService({ models }).answer(tenant, "How many failed automation runs?");
  assert.match(answer.answer, /not available to your role/i);
});

test("assistant answers supported questions with scoped counts and evidence rather than generated claims", async () => {
  const { models } = makeModels();
  const service = createIntelligenceService({
    models,
    clock: () => new Date("2026-06-10T12:00:00Z"),
  });

  const overdue = await service.answer(managerTenant(), "How many tasks are overdue?");
  assert.match(overdue.answer, /1 open task past due/);
  assert.equal(overdue.source, "operational_records");
  assert.equal(overdue.evidence[0].records[0].id, "task-overdue");

  const unsupported = await service.answer(managerTenant(), "Forecast next quarter revenue");
  assert.match(unsupported.answer, /supported topics/i);
  assert.deepEqual(unsupported.evidence, []);
});

test("employee intelligence only aggregates assigned tasks and personal approval requests", async () => {
  const { models, aggregateFilters, taskFilters, approvalFilters } = makeModels();
  const tenant = {
    organizationId,
    membership: { _id: memberId, departmentIds: [departmentId] },
    role: { name: "Employee / Faculty", permissions: ["intelligence:read"] },
  };

  await createIntelligenceService({ models, clock: () => new Date("2026-06-10T12:00:00Z") }).overview(tenant);

  assert.ok(aggregateFilters.every((filter) => filter.assignedToMembershipId === memberId));
  assert.ok(taskFilters.every((filter) => filter.assignedToMembershipId === memberId));
  assert.deepEqual(approvalFilters[0].$or, [
    { requesterMembershipId: memberId },
    { activeApproverMembershipIds: memberId },
  ]);
});

async function withRouter({ permissions, run }) {
  const membershipModel = {
    findOne(selector) {
      assert.equal(selector.organizationId, organizationId);
      return {
        populate() { return this; },
        then(resolve) {
          resolve({
            _id: memberId,
            organizationId: { _id: organizationId, name: "Tenant" },
            roleId: { name: "Custom role", permissions },
            departmentIds: [departmentId],
          });
        },
      };
    },
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.auth = { user: { _id: "dddddddddddddddddddddddd" } }; next(); });
  app.use("/api/v1/intelligence", createIntelligenceRouter({
    config: { sessionSecret: "a".repeat(40) },
    models: { Membership: membershipModel },
    service: {
      overview: async () => ({ summary: { openTasks: 0 }, findings: [] }),
      report: async () => ({ basis: "current_snapshot", summary: { openTasks: 0 } }),
      answer: async (_tenant, question) => ({ answer: `Answered: ${question}`, evidence: [] }),
    },
    authenticateUser: (_req, _res, next) => next(),
  }));
  app.use(errorHandler);
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}/api/v1/intelligence/overview`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("intelligence API requires an authorized tenant membership and permission", async () => {
  await withRouter({ permissions: ["intelligence:read"], run: async (url) => {
    const response = await fetch(url, { headers: { "X-Organization-Id": organizationId } });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data.summary, { openTasks: 0 });
  } });
  await withRouter({ permissions: [], run: async (url) => {
    const response = await fetch(url, { headers: { "X-Organization-Id": organizationId } });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, "FORBIDDEN");
  } });
});

test("reports and assistant endpoints retain tenant permission gates and validate questions", async () => {
  await withRouter({ permissions: ["intelligence:read"], run: async (url) => {
    const reportResponse = await fetch(url.replace("/overview", "/reports"), {
      headers: { "X-Organization-Id": organizationId },
    });
    assert.equal(reportResponse.status, 200);
    assert.equal((await reportResponse.json()).data.report.basis, "current_snapshot");

    const assistantResponse = await fetch(url.replace("/overview", "/assistant"), {
      method: "POST",
      headers: { "X-Organization-Id": organizationId, "Content-Type": "application/json" },
      body: JSON.stringify({ question: "How many tasks are open?" }),
    });
    assert.equal(assistantResponse.status, 200);
    assert.equal((await assistantResponse.json()).data.response.answer, "Answered: How many tasks are open?");

    const invalidResponse = await fetch(url.replace("/overview", "/assistant"), {
      method: "POST",
      headers: { "X-Organization-Id": organizationId, "Content-Type": "application/json" },
      body: JSON.stringify({ question: "?", organizationId }),
    });
    assert.equal(invalidResponse.status, 400);
    assert.equal((await invalidResponse.json()).error.code, "VALIDATION_FAILED");
  } });
  await withRouter({ permissions: [], run: async (url) => {
    const response = await fetch(url.replace("/overview", "/reports"), {
      headers: { "X-Organization-Id": organizationId },
    });
    assert.equal(response.status, 403);
  } });
});
