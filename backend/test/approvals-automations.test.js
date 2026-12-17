import test from "node:test";
import assert from "node:assert/strict";
import { createApprovalService } from "../src/modules/approvals/service.js";
import { createAutomationService } from "../src/modules/automations/service.js";
import { createTaskService } from "../src/modules/tasks/service.js";
import { matchesAutomationConditions, validateAutomationRule } from "../src/modules/automations/validation.js";

const organizationId = "fedcba987654321001234567";
const departmentId = "aaaaaaaaaaaaaaaaaaaaaaaa";
const otherDepartmentId = "aaaaaaaaaaaaaaaaaaaaaaab";
const requesterId = "bbbbbbbbbbbbbbbbbbbbbbbb";
const approverOneId = "cccccccccccccccccccccccc";
const approverTwoId = "dddddddddddddddddddddddd";
const taskId = "eeeeeeeeeeeeeeeeeeeeeeee";
const ruleId = "ffffffffffffffffffffffff";
const projectId = "111111111111111111111111";

function query(value) {
  const resolved = () => typeof value === "function" ? value() : value;
  return {
    populate() { return this; },
    select() { return this; },
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    lean: async () => resolved(),
    then(resolve, reject) { return Promise.resolve(resolved()).then(resolve, reject); },
  };
}

function approvalFixture() {
  const actions = [];
  const notifications = [];
  let request = null;
  const members = new Map([
    [requesterId, { _id: requesterId, roleId: { permissions: ["approvals:read"] } }],
    [approverOneId, { _id: approverOneId, roleId: { permissions: ["approvals:decide"] } }],
    [approverTwoId, { _id: approverTwoId, roleId: { permissions: ["approvals:decide"] } }],
  ]);
  const models = {
    Department: {
      findOne(selector) {
        const isScoped = !selector._id?.$in || selector._id.$in.includes(selector._id);
        const allowed = selector._id === departmentId && selector.organizationId === organizationId
          && (!selector._id?.$in || selector._id.$in.includes(departmentId));
        return query(allowed && isScoped ? { _id: departmentId } : null);
      },
    },
    Membership: {
      findOne(selector) {
        const found = members.get(String(selector._id));
        return query(found && selector.organizationId === organizationId
          && selector.status === "active" && selector.departmentIds === departmentId ? found : null);
      },
      find(selector) {
        return query([...members.values()].filter((member) => selector.organizationId === organizationId
          && selector.status === "active" && selector.departmentIds === departmentId
          && String(member.roleId?._id) === String(selector.roleId)));
      },
    },
    Role: { findOne: () => query(null) },
    ApprovalRequest: {
      async create(record) {
        request = {
          _id: "222222222222222222222222",
          ...record,
          async save() { return this; },
        };
        return request;
      },
      findOne(selector) {
        return query(request && String(request._id) === String(selector._id)
          && String(request.organizationId) === String(selector.organizationId)
          && (!selector.status || request.status === selector.status)
          && (!selector.requesterMembershipId || String(request.requesterMembershipId) === String(selector.requesterMembershipId))
          ? request : null);
      },
    },
    ApprovalAction: { create: async (record) => { actions.push(record); return record; } },
    Notification: { insertMany: async (records) => { notifications.push(...records); return records; } },
  };
  return { models, actions, notifications, getRequest: () => request, members };
}

function approvalTenant(member, permissions = ["approvals:read", "approvals:decide"], departments = [departmentId]) {
  return {
    organizationId,
    membership: { _id: member, departmentIds: departments },
    role: { name: "Manager / HOD", permissions },
  };
}

test("approval requests enforce sequential levels and persist each decision and notification", async () => {
  const fixture = approvalFixture();
  const completed = [];
  const service = createApprovalService({
    models: fixture.models,
    onDecision: async (_tenant, decision) => completed.push(decision),
    clock: () => new Date("2026-01-02T03:04:05.000Z"),
  });
  const request = await service.create(approvalTenant(requesterId), {
    title: "Budget review",
    departmentId,
    approverLevels: [[{ type: "member", membershipId: approverOneId }], [{ type: "member", membershipId: approverTwoId }]],
  });

  await assert.rejects(() => service.act(approvalTenant(approverTwoId), request._id, "approved", ""),
    (error) => error.code === "APPROVER_NOT_ASSIGNED");
  await service.act(approvalTenant(approverOneId), request._id, "approved", "");
  assert.equal(request.status, "pending");
  assert.equal(request.activeStepIndex, 1);
  assert.equal(fixture.notifications.at(-1).recipientMembershipId, approverTwoId);
  await service.act(approvalTenant(approverTwoId), request._id, "approved", "");
  assert.equal(request.status, "approved");
  assert.deepEqual(fixture.actions.map((action) => action.action), ["submitted", "approved", "approved"]);
  assert.equal(completed.length, 0);
});

test("approval rejection requires a reason and HODs cannot create requests outside assigned departments", async () => {
  const fixture = approvalFixture();
  const service = createApprovalService({ models: fixture.models });
  const request = await service.create(approvalTenant(requesterId), {
    title: "Purchase approval",
    departmentId,
    approverLevels: [[{ type: "member", membershipId: approverOneId }]],
  });
  await assert.rejects(() => service.act(approvalTenant(approverOneId, ["approvals:read"]), request._id, "approved", ""),
    (error) => error.code === "FORBIDDEN");
  await assert.rejects(() => service.act(approvalTenant(approverOneId), request._id, "rejected", ""),
    (error) => error.code === "APPROVAL_COMMENT_REQUIRED");
  await assert.rejects(() => service.create(approvalTenant(requesterId), {
    title: "Other department request",
    departmentId: otherDepartmentId,
    approverLevels: [[{ type: "member", membershipId: approverOneId }]],
  }), (error) => error.code === "DEPARTMENT_NOT_FOUND");
});

test("requested changes can be resubmitted and workflow approvals notify the execution coordinator", async () => {
  const fixture = approvalFixture();
  const decisions = [];
  const service = createApprovalService({
    models: fixture.models,
    onDecision: async (_tenant, decision) => decisions.push(decision),
  });
  const request = await service.create(approvalTenant(requesterId), {
    title: "Reimbursement",
    departmentId,
    approverLevels: [[{ type: "member", membershipId: approverOneId }]],
  });
  await service.act(approvalTenant(approverOneId), request._id, "changes_requested", "Attach the receipt.");
  assert.equal(request.status, "changes_requested");
  await service.resubmit(approvalTenant(requesterId), request._id, "Receipt attached.");
  assert.equal(request.status, "pending");
  assert.equal(request.revision, 2);
  assert.equal(request.activeStepIndex, 0);

  const workflowTenant = approvalTenant(requesterId, ["approvals:read", "workflows:execute"]);
  const linkedRequest = await service.createFromWorkflow(workflowTenant, {
    title: "Workflow approval",
    departmentId,
    approver: { type: "member", membershipId: approverOneId },
  }, {
    executionId: "666666666666666666666666",
    nodeId: "approval-node",
  });
  await service.act(approvalTenant(approverOneId), linkedRequest._id, "approved", "");
  assert.equal(decisions.length, 1);
  assert.equal(String(decisions[0].executionId), "666666666666666666666666");
  assert.equal(decisions[0].decision, "approved");
});

test("approval creation rejects cross-tenant approvers", async () => {
  const fixture = approvalFixture();
  const service = createApprovalService({ models: fixture.models });
  await assert.rejects(() => service.create(approvalTenant(requesterId), {
    title: "Cross-tenant approver",
    departmentId,
    approverLevels: [[{ type: "member", membershipId: "333333333333333333333333" }]],
  }), (error) => error.code === "APPROVER_OUT_OF_SCOPE");
});

function automationFixture({ failOnce = false } = {}) {
  const state = { logs: [], calls: 0 };
  const rule = {
    _id: ruleId,
    organizationId,
    departmentId,
    enabled: true,
    triggerEvent: "task.created",
    conditions: [{ field: "task.priority", operator: "equals", value: "high" }],
    actions: [{ type: "create_task", config: { projectId, title: "Follow-up task" } }],
  };
  const match = (record, selector) => Boolean(record) && Object.entries(selector).every(([key, value]) => {
    const actual = record[key];
    if (value && typeof value === "object" && "$in" in value) return value.$in.includes(actual);
    return String(actual) === String(value);
  });
  const models = {
    AutomationRule: {
      find: (selector) => query(selector.organizationId === organizationId ? [rule] : []),
      findOne: (selector) => query(match(rule, selector) ? rule : null),
    },
    AutomationLog: {
      async create(record) {
        if (state.logs.some((item) => item.ruleId === record.ruleId && item.idempotencyKey === record.idempotencyKey)) {
          const error = new Error("duplicate");
          error.code = 11000;
          throw error;
        }
        const log = { _id: "444444444444444444444444", ...structuredClone(record) };
        state.logs.push(log);
        return log;
      },
      findOne: (selector) => query(state.logs.find((log) => match(log, selector)) || null),
      findOneAndUpdate(selector, update) {
        return query(() => {
          const log = state.logs.find((item) => match(item, selector));
          if (!log) return null;
          Object.assign(log, update.$set || {});
          for (const [key, increment] of Object.entries(update.$inc || {})) log[key] = (log[key] || 0) + increment;
          return log;
        });
      },
    },
  };
  const taskService = {
    async create() {
      state.calls += 1;
      if (failOnce && state.calls === 1) throw new Error("internal task data");
      return { _id: "555555555555555555555555" };
    },
  };
  return { models, state, taskService, rule };
}

function automationTenant() {
  return {
    organizationId,
    membership: { _id: requesterId, departmentIds: [departmentId] },
    role: { name: "Organization Admin", permissions: ["automations:manage", "organization:manage"] },
  };
}

test("automation event runs are idempotent and do not replay completed actions", async () => {
  const fixture = automationFixture();
  const service = createAutomationService({ models: fixture.models, taskService: fixture.taskService, workflowService: {} });
  const event = {
    task: { _id: taskId, status: "todo", priority: "high", title: "Source task" },
    departmentId,
    eventKey: "source-task-v2",
  };
  const first = await service.handleEvent(automationTenant(), "task.created", event);
  const duplicate = await service.handleEvent(automationTenant(), "task.created", event);
  const looped = await service.handleEvent(automationTenant(), "task.created", { ...event, eventKey: "loop-event", automationDepth: 1 });
  assert.equal(first[0].executionStatus, "completed");
  assert.equal(duplicate[0]._id, first[0]._id);
  assert.deepEqual(looped, []);
  assert.equal(fixture.state.calls, 1);
});

test("automation failures are persisted and retries are bounded and resumable", async () => {
  const fixture = automationFixture({ failOnce: true });
  const service = createAutomationService({ models: fixture.models, taskService: fixture.taskService, workflowService: {} });
  const [failed] = await service.handleEvent(automationTenant(), "task.created", {
    task: { _id: taskId, status: "todo", priority: "high", title: "Source task" },
    departmentId,
    eventKey: "source-task-retry-v1",
  });
  assert.equal(failed.executionStatus, "failed");
  assert.equal(failed.errorDetails, "The automation action failed.");
  const retried = await service.retry(automationTenant(), failed._id);
  assert.equal(retried.executionStatus, "completed");
  assert.equal(retried.attempt, 2);
  assert.equal(fixture.state.calls, 2);
});

test("automation-created tasks are unique per persisted log action", async () => {
  let task = null;
  let creates = 0;
  const service = createTaskService({
    models: {
      Project: { findOne: () => query({ _id: projectId, departmentId }) },
      Task: {
        findOne: () => query(task),
        async create(record) {
          creates += 1;
          task = { _id: "777777777777777777777777", ...record };
          return task;
        },
      },
      TaskHistory: { create: async () => {} },
    },
  });
  const tenant = automationTenant();
  const options = { automation: true, automationDepth: 1, automationLogId: ruleId, automationActionIndex: 0 };
  const values = { projectId, title: "Idempotent follow-up" };
  const first = await service.create(tenant, values, options);
  const retried = await service.create(tenant, values, options);
  assert.equal(first._id, retried._id);
  assert.equal(creates, 1);
});

test("automation conditions and definitions reject arbitrary paths and operators", () => {
  assert.equal(matchesAutomationConditions([
    { field: "task.priority", operator: "equals", value: "high" },
  ], { task: { priority: "high" } }), true);
  assert.throws(() => validateAutomationRule({
    name: "Unsafe rule",
    departmentId,
    triggerEvent: "task.created",
    conditions: [{ field: "task.constructor", operator: "equals", value: "x" }],
    actions: [{ type: "notify", config: {} }],
  }), (error) => error.code === "INVALID_AUTOMATION_CONDITION");
});
