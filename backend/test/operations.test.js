import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createDepartmentRouter } from "../src/modules/departments/routes.js";
import { createPeopleRouter } from "../src/modules/people/routes.js";
import { createRoleRouter } from "../src/modules/roles/routes.js";
import { createNotificationRouter } from "../src/modules/notifications/routes.js";
import { createProjectRouter } from "../src/modules/projects/routes.js";
import { createTaskRouter } from "../src/modules/tasks/routes.js";
import { createDepartmentService } from "../src/modules/departments/service.js";
import { createPeopleService } from "../src/modules/people/service.js";
import { createRoleService } from "../src/modules/roles/service.js";
import { createNotificationService } from "../src/modules/notifications/service.js";
import { hashInviteToken } from "../src/modules/people/service.js";
import { createProjectService } from "../src/modules/projects/service.js";
import { createTaskService } from "../src/modules/tasks/service.js";
import { createAuthService, hashRefreshToken } from "../src/modules/auth/service.js";
import { errorHandler } from "../src/middleware/errors.js";

const userId = "0123456789abcdef01234567";
const organizationA = "fedcba987654321001234567";
const organizationB = "fedcba987654321001234568";
const departmentA = "aaaaaaaaaaaaaaaaaaaaaaaa";

function queryResult(value) {
  return {
    populate() { return this; },
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
    select() { return this; },
    lean: async () => value,
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
  };
}

async function withOperationsRouter({
  membership,
  departmentModel = {},
  peopleModels = {},
  roleModel = {},
  notificationModel = {},
  projectModel = {},
  taskModel = {},
  taskHistoryModel = {},
}, run) {
  const membershipModel = {
    findOne(selector) {
      assert.equal(selector.userId, userId);
      return {
        populate() { return this; },
        then(resolve) {
          resolve(selector.organizationId === organizationA ? membership : null);
        },
      };
    },
  };
  const models = {
    Department: departmentModel,
    Invitation: peopleModels.Invitation || {},
    Membership: membershipModel,
    Notification: notificationModel,
    Project: projectModel,
    Role: roleModel,
    Session: {},
    Task: taskModel,
    TaskHistory: taskHistoryModel,
    User: {},
    ...peopleModels,
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.auth = { user: { _id: userId } }; next(); });
  const routerOptions = {
    config: { sessionSecret: "a".repeat(40) },
    authenticateUser: (_req, _res, next) => next(),
  };
  app.use("/api/v1/departments", createDepartmentRouter({ ...routerOptions, models }));
  app.use("/api/v1/people", createPeopleRouter({ ...routerOptions, models }));
  app.use("/api/v1/roles", createRoleRouter({ ...routerOptions, models }));
  app.use("/api/v1/notifications", createNotificationRouter({ ...routerOptions, models }));
  app.use("/api/v1/projects", createProjectRouter({ ...routerOptions, models }));
  app.use("/api/v1/tasks", createTaskRouter({ ...routerOptions, models }));
  app.use(errorHandler);
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}/api/v1`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

function tenantMembership(permissions = ["departments:read"], departmentIds = []) {
  return {
    _id: "bbbbbbbbbbbbbbbbbbbbbbbb",
    organizationId: { _id: organizationA, name: "Tenant A", type: "company" },
    roleId: { name: "Manager / HOD", permissions },
    departmentIds,
  };
}

test("all Phase 3 routes deny a tenant without an active membership", async () => {
  await withOperationsRouter({ membership: tenantMembership() }, async (baseUrl) => {
    for (const resource of ["departments", "people", "roles", "notifications", "projects", "tasks"]) {
      const response = await fetch(`${baseUrl}/${resource}`, {
        headers: { "X-Organization-Id": organizationB },
      });
      assert.equal(response.status, 404, resource);
      assert.equal((await response.json()).error.code, "MEMBERSHIP_NOT_FOUND", resource);
    }
  });
});

test("department listing is scoped to the manager's organization and assigned departments", async () => {
  let filter;
  const Department = {
    find(selector) {
      filter = selector;
      return {
        populate() { return this; },
        sort() { return this; },
        skip() { return this; },
        limit() { return this; },
        lean: async () => [],
      };
    },
    countDocuments: async () => 0,
  };
  await withOperationsRouter({
    membership: tenantMembership(["departments:read"], [departmentA]),
    departmentModel: Department,
  }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/departments`, {
      headers: { "X-Organization-Id": organizationA },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(filter, { organizationId: organizationA, _id: { $in: [departmentA] } });
  });
});

test("manager cannot create a department without the explicit create permission", async () => {
  let created = false;
  await withOperationsRouter({
    membership: tenantMembership(["departments:read", "departments:manage"], [departmentA]),
    departmentModel: { create: async () => { created = true; } },
  }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/departments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Organization-Id": organizationA },
      body: JSON.stringify({ name: "Finance", code: "FIN" }),
    });
    assert.equal(response.status, 403);
    assert.equal(created, false);
  });
});

test("API validation rejects malformed project and task inputs before persistence", async () => {
  await withOperationsRouter({
    membership: tenantMembership(["projects:read", "projects:manage", "tasks:read", "tasks:manage"]),
  }, async (baseUrl) => {
    const projectResponse = await fetch(`${baseUrl}/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Organization-Id": organizationA },
      body: JSON.stringify({ name: "x", departmentId: "invalid" }),
    });
    assert.equal(projectResponse.status, 400);

    const taskResponse = await fetch(`${baseUrl}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Organization-Id": organizationA },
      body: JSON.stringify({ projectId: "invalid", title: "x" }),
    });
    assert.equal(taskResponse.status, 400);
  });
});

test("employees with task-update permission cannot create organization tasks", async () => {
  await withOperationsRouter({
    membership: tenantMembership(["tasks:read", "tasks:manage"], [departmentA]),
  }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Organization-Id": organizationA },
      body: JSON.stringify({ projectId: "dddddddddddddddddddddddd", title: "New task" }),
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, "FORBIDDEN");
  });
});

test("department service applies organization and department scope to updates", async () => {
  let selector;
  const service = createDepartmentService({
    models: {
      Department: {
        findOneAndUpdate(query, update) {
          selector = query;
          return queryResult({ _id: departmentA, ...update.$set });
        },
      },
    },
  });
  await service.update({
    organizationId: organizationA,
    membership: { departmentIds: [departmentA] },
    role: { permissions: ["departments:manage"] },
  }, departmentA, { name: "Finance" });
  assert.deepEqual(selector, {
    organizationId: organizationA,
    _id: { $in: [departmentA] },
  });
});

test("department creation persists organization ownership and normalized codes", async () => {
  let inserted;
  const service = createDepartmentService({
    models: {
      Department: {
        create: async (record) => {
          inserted = record;
          return { ...record, toObject: () => record };
        },
      },
    },
  });
  const result = await service.create({
    organizationId: organizationA,
    role: { permissions: ["organization:manage"] },
  }, { name: "Admissions", code: "adm", description: "Student intake" });
  assert.equal(inserted.organizationId, organizationA);
  assert.equal(inserted.code, "ADM");
  assert.equal(result.name, "Admissions");
});

test("department deletion refuses to orphan suspended memberships", async () => {
  let deleted = false;
  const service = createDepartmentService({
    models: {
      Department: {
        countDocuments: async () => 0,
        findOneAndDelete() { deleted = true; return queryResult({ _id: departmentA }); },
      },
      Membership: { countDocuments: async () => 1 },
    },
  });
  await assert.rejects(
    service.remove({ organizationId: organizationA, role: { permissions: ["organization:manage"] } }, departmentA),
    (error) => error.code === "DEPARTMENT_IN_USE",
  );
  assert.equal(deleted, false);
});

test("department deletion refuses pending invitation references", async () => {
  const service = createDepartmentService({
    models: {
      Department: { countDocuments: async () => 0 },
      Membership: { countDocuments: async () => 0 },
      Invitation: { countDocuments: async () => 1 },
    },
  });
  await assert.rejects(
    service.remove({ organizationId: organizationA, role: { permissions: ["organization:manage"] } }, departmentA),
    (error) => error.code === "DEPARTMENT_IN_USE",
  );
});

test("department hierarchy updates reject moving a department beneath its descendant", async () => {
  const descendantId = "eeeeeeeeeeeeeeeeeeeeeeee";
  const selectors = [];
  const service = createDepartmentService({
    models: {
      Department: {
        findOne(selector) {
          selectors.push(selector);
          return { select: async () => ({ parentDepartmentId: departmentA }) };
        },
      },
    },
  });
  await assert.rejects(
    service.update({
      organizationId: organizationA,
      membership: { departmentIds: [departmentA] },
      role: { permissions: ["organization:manage"] },
    }, departmentA, { parentDepartmentId: descendantId }),
    (error) => error.code === "DEPARTMENT_HIERARCHY_CYCLE",
  );
  assert.deepEqual(selectors, [{ _id: descendantId, organizationId: organizationA }]);
});

test("adding an existing person creates a tenant-scoped membership and event notification", async () => {
  const roleId = "cccccccccccccccccccccccc";
  const memberId = "dddddddddddddddddddddddd";
  let createdMembership;
  let createdNotification;
  const service = createPeopleService({
    models: {
      Role: { findOne: () => queryResult({ _id: roleId, name: "Employee / Faculty", permissions: ["tasks:read"] }) },
      Department: { find: () => ({ select: () => queryResult([{ _id: departmentA }]) }) },
      User: { findOne: () => queryResult({ _id: "ffffffffffffffffffffffff", email: "member@example.test", displayName: "Member" }) },
      Membership: { create: async (record) => { createdMembership = record; return { _id: memberId, ...record }; } },
      Notification: { create: async (record) => { createdNotification = record; } },
    },
  });
  const result = await service.addMember({
    organizationId: organizationA,
    membership: { _id: "bbbbbbbbbbbbbbbbbbbbbbbb" },
    role: { permissions: ["organization:manage"] },
  }, { email: "member@example.test", roleId, departmentIds: [departmentA] });
  assert.equal(String(createdMembership.organizationId), organizationA);
  assert.deepEqual(createdMembership.departmentIds, [departmentA]);
  assert.equal(String(result._id), memberId);
  assert.equal(String(createdNotification.organizationId), organizationA);
  assert.equal(String(createdNotification.recipientMembershipId), memberId);
});

test("invitation creation returns a one-time token while persisting only its hash", async () => {
  const roleId = "cccccccccccccccccccccccc";
  let storedInvitation;
  const service = createPeopleService({
    models: {
      Role: { findOne: () => queryResult({ _id: roleId, name: "Employee / Faculty", permissions: [] }) },
      Department: { find: () => ({ select: () => queryResult([]) }) },
      User: { exists: async () => false },
      Invitation: {
        findOne: () => queryResult(null),
        create: async (record) => { storedInvitation = record; return { _id: "dddddddddddddddddddddddd", ...record }; },
      },
    },
    clock: () => new Date("2025-01-01T00:00:00Z"),
  });
  const result = await service.invite({
    organizationId: organizationA,
    membership: { _id: "bbbbbbbbbbbbbbbbbbbbbbbb" },
    role: { permissions: ["organization:manage"] },
  }, { email: "invitee@example.test", roleId, departmentIds: [] });
  assert.equal(result.token.length, 43);
  assert.equal(storedInvitation.tokenHash, hashInviteToken(result.token));
  assert.equal("token" in storedInvitation, false);
  assert.equal(storedInvitation.expiresAt.toISOString(), "2025-01-08T00:00:00.000Z");
});

test("invitation acceptance creates the invited tenant membership and a secure session", async () => {
  const rawToken = "one-time-invitation-token-".padEnd(43, "x");
  const invitation = {
    _id: "dddddddddddddddddddddddd",
    organizationId: organizationA,
    email: "invitee@example.test",
    roleId: "cccccccccccccccccccccccc",
    departmentIds: [departmentA],
    createdByMembershipId: "bbbbbbbbbbbbbbbbbbbbbbbb",
    tokenHash: hashRefreshToken(rawToken),
  };
  let membership;
  let consumed;
  let session;
  const service = createAuthService({
    secret: "a".repeat(40),
    clock: () => new Date("2025-01-01T00:00:00Z"),
    models: {
      Invitation: {
        findOne: () => queryResult(invitation),
        updateOne: async (filter, update) => { consumed = { filter, update }; return { modifiedCount: 1 }; },
      },
      User: {
        exists: async () => false,
        create: async (record) => ({ _id: "ffffffffffffffffffffffff", tokenVersion: 0, ...record }),
      },
      Membership: { create: async (record) => { membership = record; return { _id: "eeeeeeeeeeeeeeeeeeeeeeee", ...record }; } },
      Session: { create: async (record) => { session = record; return { _id: "111111111111111111111111", ...record }; } },
      Organization: { findById: () => queryResult({ _id: organizationA, name: "Tenant A", slug: "tenant-a", type: "company" }) },
      Role: { findById: () => queryResult({ name: "Employee / Faculty", permissions: ["tasks:read"] }) },
      Notification: { create: async () => ({}) },
    },
  });
  const result = await service.acceptInvitation({ token: rawToken, displayName: "Invitee", password: "a secure passphrase" });
  assert.equal(membership.organizationId, organizationA);
  assert.deepEqual(membership.departmentIds, [departmentA]);
  assert.equal(consumed.filter.status, "pending");
  assert.equal(consumed.update.$set.status, "accepted");
  assert.equal(session.refreshTokenHash.length, 64);
  assert.equal(result.organization.name, "Tenant A");
  assert.equal(result.accessToken.split(".").length, 3);
});

test("project creation validates tenant department ownership and persists tenant context", async () => {
  let inserted;
  const service = createProjectService({
    models: {
      Department: { findOne: () => ({ select: async () => ({ _id: departmentA }) }) },
      Project: { create: async (record) => { inserted = record; return record; } },
    },
  });
  const project = await service.create({
    organizationId: organizationA,
    membership: { _id: "bbbbbbbbbbbbbbbbbbbbbbbb" },
    role: { permissions: ["projects:manage"] },
  }, { name: "Admissions Upgrade", departmentId: departmentA, dueDate: "2026-03-01" });
  assert.equal(inserted.organizationId, organizationA);
  assert.equal(inserted.departmentId, departmentA);
  assert.equal(inserted.name, "Admissions Upgrade");
  assert.equal(project.status, "planned");
});

test("projects reject foreign departments and inverted schedules", async () => {
  let created = false;
  const service = createProjectService({
    models: {
      Department: { findOne: () => ({ select: async () => null }) },
      Project: { create: async () => { created = true; } },
    },
  });
  const tenant = {
    organizationId: organizationA,
    membership: { _id: "bbbbbbbbbbbbbbbbbbbbbbbb" },
    role: { permissions: ["projects:manage"] },
  };
  await assert.rejects(
    service.create(tenant, { name: "Foreign project", departmentId: departmentA }),
    (error) => error.code === "DEPARTMENT_NOT_FOUND",
  );
  await assert.rejects(
    service.create(tenant, {
      name: "Invalid schedule",
      departmentId: departmentA,
      startDate: "2025-03-02",
      dueDate: "2025-03-01",
    }),
    (error) => error.code === "INVALID_PROJECT_SCHEDULE",
  );
  assert.equal(created, false);
});

test("project queries are restricted to the manager's assigned departments", async () => {
  let filter;
  const service = createProjectService({
    models: {
      Project: {
        find(selector) {
          filter = selector;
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
    },
  });
  await service.list({
    organizationId: organizationA,
    membership: { departmentIds: [departmentA] },
    role: { permissions: ["projects:read", "projects:manage"] },
  }, {});
  assert.deepEqual(filter, {
    organizationId: organizationA,
    archivedAt: null,
    departmentId: { $in: [departmentA] },
  });
});

test("a project department cannot change while tasks still reference it", async () => {
  const projectId = "dddddddddddddddddddddddd";
  const service = createProjectService({
    models: {
      Project: { findOne: () => ({ select: async () => ({ departmentId: departmentA, startDate: null, dueDate: null }) }) },
      Department: { findOne: () => ({ select: async () => ({ _id: "ffffffffffffffffffffffff" }) }) },
      Task: { countDocuments: async () => 1 },
    },
  });
  await assert.rejects(
    service.update({
      organizationId: organizationA,
      membership: { departmentIds: [departmentA] },
      role: { permissions: ["projects:manage"] },
    }, projectId, { departmentId: "ffffffffffffffffffffffff" }),
    (error) => error.code === "PROJECT_HAS_TASKS",
  );
});

test("projects cannot be marked complete while active tasks remain unfinished", async () => {
  const projectId = "dddddddddddddddddddddddd";
  const service = createProjectService({
    models: {
      Project: { findOne: () => ({ select: async () => ({ status: "in_progress", startDate: null, dueDate: null, departmentId: departmentA }) }) },
      Task: { countDocuments: async () => 1 },
    },
  });
  await assert.rejects(
    service.update({
      organizationId: organizationA,
      membership: { departmentIds: [departmentA] },
      role: { permissions: ["projects:manage"] },
    }, projectId, { status: "completed" }),
    (error) => error.code === "PROJECT_HAS_UNFINISHED_TASKS",
  );
});

test("project archival is blocked until its active tasks are archived", async () => {
  const projectId = "dddddddddddddddddddddddd";
  let updated = false;
  const service = createProjectService({
    models: {
      Project: {
        findOne: () => ({ select: async () => ({ _id: projectId }) }),
        findOneAndUpdate: () => { updated = true; return queryResult({ _id: projectId, archivedAt: new Date() }); },
      },
      Task: { countDocuments: async () => 1 },
    },
  });
  await assert.rejects(
    service.archive({
      organizationId: organizationA,
      membership: { departmentIds: [departmentA] },
      role: { permissions: ["projects:manage"] },
    }, projectId),
    (error) => error.code === "PROJECT_HAS_ACTIVE_TASKS",
  );
  assert.equal(updated, false);
});

test("task creation scopes projects and assignees to tenant departments and records history", async () => {
  const assigneeId = "cccccccccccccccccccccccc";
  const projectId = "dddddddddddddddddddddddd";
  let inserted;
  let history;
  let notification;
  const events = [];
  const service = createTaskService({
    onEvent: async (...event) => events.push(event),
    models: {
      Project: { findOne: () => ({ select: async () => ({ _id: projectId, departmentId: departmentA }) }) },
      Membership: { findOne: () => ({ select: async () => ({ _id: assigneeId }) }) },
      Task: { create: async (record) => { inserted = { _id: "eeeeeeeeeeeeeeeeeeeeeeee", ...record }; return inserted; } },
      TaskHistory: { create: async (record) => { history = record; } },
      Notification: { create: async (record) => { notification = record; } },
    },
  });
  const task = await service.create({
    organizationId: organizationA,
    membership: { _id: "bbbbbbbbbbbbbbbbbbbbbbbb", departmentIds: [departmentA] },
    role: { permissions: ["projects:manage", "tasks:manage"] },
  }, { projectId, title: "Review applications", assignedToMembershipId: assigneeId });
  assert.equal(inserted.organizationId, organizationA);
  assert.equal(inserted.projectId, projectId);
  assert.equal(inserted.departmentId, departmentA);
  assert.equal(task.status, "todo");
  assert.equal(history.action, "created");
  assert.equal(history.organizationId, organizationA);
  assert.equal(notification.type, "task_assigned");
  assert.equal(notification.recipientMembershipId, assigneeId);
  assert.equal(events[0][1], "task.created");
  assert.equal(String(events[0][2].task._id), String(task._id));
});

test("task creation rejects assignees from another department", async () => {
  let created = false;
  const service = createTaskService({
    models: {
      Project: { findOne: () => ({ select: async () => ({ _id: "dddddddddddddddddddddddd", departmentId: departmentA }) }) },
      Membership: { findOne: () => ({ select: async () => null }) },
      Task: { create: async () => { created = true; } },
    },
  });
  await assert.rejects(
    service.create({
      organizationId: organizationA,
      membership: { _id: "bbbbbbbbbbbbbbbbbbbbbbbb", departmentIds: [departmentA] },
      role: { permissions: ["projects:manage", "tasks:manage"] },
    }, {
      projectId: "dddddddddddddddddddddddd",
      title: "Out-of-scope assignment",
      assignedToMembershipId: "cccccccccccccccccccccccc",
    }),
    (error) => error.code === "ASSIGNEE_OUT_OF_SCOPE",
  );
  assert.equal(created, false);
});

test("employees can change only the status of their own assigned tasks", async () => {
  const membershipId = "bbbbbbbbbbbbbbbbbbbbbbbb";
  const taskId = "eeeeeeeeeeeeeeeeeeeeeeee";
  const current = {
    _id: taskId,
    organizationId: organizationA,
    projectId: "dddddddddddddddddddddddd",
    departmentId: departmentA,
    assignedToMembershipId: membershipId,
    title: "Review applications",
    status: "todo",
    priority: "medium",
    dueDate: null,
    completedAt: null,
    version: 0,
  };
  let update;
  let history;
  const events = [];
  const service = createTaskService({
    clock: () => new Date("2025-02-01T00:00:00Z"),
    onEvent: async (...event) => events.push(event),
    models: {
      Task: {
        findOne: () => queryResult(current),
        findOneAndUpdate: async (_filter, changes) => { update = changes; return { ...current, ...changes.$set, version: 1 }; },
      },
      TaskHistory: { create: async (record) => { history = record; } },
      Notification: { create: async () => assert.fail("A task change must not notify its own actor.") },
    },
  });
  const tenant = {
    organizationId: organizationA,
    membership: { _id: membershipId, departmentIds: [departmentA] },
    role: { permissions: ["tasks:manage"] },
  };
  await assert.rejects(service.update(tenant, taskId, { title: "Other work" }), (error) => error.code === "TASK_UPDATE_RESTRICTED");
  const result = await service.update(tenant, taskId, { status: "done" });
  assert.equal(result.status, "done");
  assert.equal(update.$set.completedAt.toISOString(), "2025-02-01T00:00:00.000Z");
  assert.equal(history.action, "status_changed");
  assert.deepEqual(history.changes.map((change) => change.field), ["status", "completedAt"]);
  assert.equal(events[0][1], "task.completed");
});

test("task details return tenant-scoped paginated history", async () => {
  const taskId = "eeeeeeeeeeeeeeeeeeeeeeee";
  let taskFilter;
  let historyFilter;
  const service = createTaskService({
    models: {
      Task: {
        findOne(filter) {
          taskFilter = filter;
          return {
            populate() { return this; },
            lean: async () => ({ _id: taskId, departmentId: departmentA, assignedToMembershipId: "bbbbbbbbbbbbbbbbbbbbbbbb" }),
          };
        },
      },
      TaskHistory: {
        find(filter) {
          historyFilter = filter;
          return {
            populate() { return this; },
            sort() { return this; },
            skip() { return this; },
            limit() { return this; },
            lean: async () => [{ action: "created" }],
          };
        },
        countDocuments: async () => 1,
      },
    },
  });
  const result = await service.get({
    organizationId: organizationA,
    membership: { _id: "bbbbbbbbbbbbbbbbbbbbbbbb", departmentIds: [departmentA] },
    role: { permissions: ["tasks:read"] },
  }, taskId, { page: "1", limit: "10" });
  assert.equal(taskFilter.organizationId, organizationA);
  assert.equal(taskFilter.assignedToMembershipId, "bbbbbbbbbbbbbbbbbbbbbbbb");
  assert.deepEqual(historyFilter, { organizationId: organizationA, taskId });
  assert.equal(result.history.items.length, 1);
  assert.equal(result.history.pagination.total, 1);
});

test("archiving a task soft-deletes it and appends immutable history", async () => {
  const taskId = "eeeeeeeeeeeeeeeeeeeeeeee";
  const current = { _id: taskId, assignedToMembershipId: "cccccccccccccccccccccccc", version: 0 };
  let archived;
  let history;
  const service = createTaskService({
    clock: () => new Date("2025-04-01T00:00:00Z"),
    models: {
      Task: {
        findOne: () => queryResult(current),
        findOneAndUpdate: async (_filter, update) => { archived = update.$set.deletedAt; return { ...current, deletedAt: archived }; },
      },
      TaskHistory: { create: async (record) => { history = record; } },
    },
  });
  await service.archive({
    organizationId: organizationA,
    membership: { _id: "bbbbbbbbbbbbbbbbbbbbbbbb", departmentIds: [departmentA] },
    role: { permissions: ["projects:manage", "tasks:manage"] },
  }, taskId);
  assert.equal(archived.toISOString(), "2025-04-01T00:00:00.000Z");
  assert.equal(history.action, "deleted");
  assert.equal(history.organizationId, organizationA);
});

test("people assignments reject department IDs from another tenant", async () => {
  const service = createPeopleService({
    models: {
      Role: { findOne: () => queryResult({ _id: "cccccccccccccccccccccccc", name: "Employee / Faculty" }) },
      Department: { find: () => ({ select: () => queryResult([]) }) },
    },
  });
  await assert.rejects(
    service.invite({
      organizationId: organizationA,
      membership: { _id: "bbbbbbbbbbbbbbbbbbbbbbbb", departmentIds: [] },
      role: { permissions: ["organization:manage"] },
    }, {
      email: "member@example.test",
      roleId: "cccccccccccccccccccccccc",
      departmentIds: [departmentA],
    }),
    (error) => error.code === "INVALID_DEPARTMENTS",
  );
});

test("custom roles are looked up, updated, and deleted only within their organization", async () => {
  const roleId = "cccccccccccccccccccccccc";
  const operations = [];
  const service = createRoleService({
    models: {
      Role: {
        findOneAndUpdate(selector) {
          operations.push(selector);
          return queryResult(null);
        },
        findOneAndDelete(selector) {
          operations.push(selector);
          return queryResult(null);
        },
      },
      Membership: { exists: async () => false },
      Invitation: { exists: async () => false },
    },
  });
  await assert.rejects(service.update(organizationA, roleId, { name: "Custom role" }), (error) => error.code === "CUSTOM_ROLE_NOT_FOUND");
  await assert.rejects(service.remove(organizationA, roleId), (error) => error.code === "CUSTOM_ROLE_NOT_FOUND");
  assert.deepEqual(operations, [
    { _id: roleId, organizationId: organizationA, builtIn: false },
    { _id: roleId, organizationId: organizationA, builtIn: false },
  ]);
});

test("notification service only lists and marks the active member's notifications", async () => {
  const membershipId = "bbbbbbbbbbbbbbbbbbbbbbbb";
  const filters = [];
  const service = createNotificationService({
    models: {
      Notification: {
        find(filter) { filters.push(filter); return queryResult([]); },
        countDocuments: async (filter) => { filters.push(filter); return 0; },
        findOneAndUpdate(filter) { filters.push(filter); return queryResult(null); },
        updateMany(filter) { filters.push(filter); return Promise.resolve({ modifiedCount: 0 }); },
      },
    },
  });
  const tenant = { organizationId: organizationA, membership: { _id: membershipId } };
  await service.list(tenant, {});
  await assert.rejects(service.markRead(tenant, "dddddddddddddddddddddddd"), (error) => error.code === "NOTIFICATION_NOT_FOUND");
  await service.markAllRead(tenant);
  assert.ok(filters.every((filter) => filter.organizationId === organizationA && filter.recipientMembershipId === membershipId));
});

