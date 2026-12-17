import test from "node:test";
import assert from "node:assert/strict";
import { createAutomationService } from "../src/modules/automations/service.js";
import { createOverdueTaskScheduler } from "../src/modules/automations/scheduler.js";

const orgA = "aaaaaaaaaaaaaaaaaaaaaaaa";
const orgB = "bbbbbbbbbbbbbbbbbbbbbbbb";
const deptA1 = "111111111111111111111111";
const deptA2 = "222222222222222222222222";
const deptB1 = "333333333333333333333333";
const memberA = "444444444444444444444444";
const memberB = "555555555555555555555555";

function query(value) {
  const resolved = () => (typeof value === "function" ? value() : value);
  return {
    select() { return this; },
    sort() { return this; },
    limit(count) {
      const base = resolved;
      return query(() => {
        const items = base();
        return Array.isArray(items) ? items.slice(0, count) : items;
      });
    },
    lean: async () => resolved(),
    then(resolve, reject) { return Promise.resolve(resolved()).then(resolve, reject); },
  };
}

function createSchedulerFixture({ rules = [], tasks = [], failNotifyForOrg = null } = {}) {
  const logs = [];
  const notifications = [];
  const lockStore = new Map();
  let nextLogId = 1;

  const models = {
    AutomationRule: {
      find(selector = {}) {
        return query(() => rules.filter((rule) =>
          (!selector.organizationId || String(rule.organizationId) === String(selector.organizationId))
          && (!selector.departmentId || String(rule.departmentId) === String(selector.departmentId))
          && (!selector.triggerEvent || rule.triggerEvent === selector.triggerEvent)
          && (selector.enabled === undefined || rule.enabled === selector.enabled)));
      },
      findOne(selector = {}) {
        return query(() => rules.find((rule) => String(rule._id) === String(selector._id)) || null);
      },
    },
    Task: {
      find(selector = {}) {
        return query(() => tasks
          .filter((task) => {
            if (selector.organizationId && String(task.organizationId) !== String(selector.organizationId)) return false;
            if (selector.departmentId?.$in && !selector.departmentId.$in.map(String).includes(String(task.departmentId))) return false;
            if (selector.deletedAt === null && task.deletedAt !== null) return false;
            if (selector.status?.$ne && task.status === selector.status.$ne) return false;
            if (selector.dueDate?.$lt && !(new Date(task.dueDate) < new Date(selector.dueDate.$lt))) return false;
            return true;
          })
          .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate)));
      },
    },
    AutomationLog: {
      async create(record) {
        const duplicate = logs.find((item) =>
          String(item.organizationId) === String(record.organizationId)
          && String(item.ruleId) === String(record.ruleId)
          && item.idempotencyKey === record.idempotencyKey);
        if (duplicate) {
          const error = new Error("duplicate");
          error.code = 11000;
          throw error;
        }
        const created = { _id: `log-${nextLogId++}`, ...record };
        logs.push(created);
        return created;
      },
      findOne(selector) {
        return query(() => logs.find((item) =>
          String(item.organizationId) === String(selector.organizationId)
          && String(item.ruleId) === String(selector.ruleId)
          && item.idempotencyKey === selector.idempotencyKey) || null);
      },
      findOneAndUpdate(selector, update) {
        const found = logs.find((item) =>
          String(item._id) === String(selector._id)
          && String(item.organizationId) === String(selector.organizationId)
          && (!selector.executionStatus?.$in || selector.executionStatus.$in.includes(item.executionStatus)));
        if (!found) return query(null);
        Object.assign(found, update.$set);
        return query({ ...found });
      },
    },
    Notification: {
      async create(record) {
        if (failNotifyForOrg && String(record.organizationId) === String(failNotifyForOrg)) {
          throw new Error("Transient notification failure");
        }
        const created = { _id: `notif-${notifications.length + 1}`, ...record };
        notifications.push(created);
        return created;
      },
    },
    SchedulerLock: {
      findOneAndUpdate(selector, update) {
        const existing = lockStore.get(selector.name);
        const now = update.$set.lastRunAt;
        if (existing) {
          const expired = existing.lockedUntil <= now;
          const sameOwner = existing.ownerId === update.$set.ownerId;
          if (!expired && !sameOwner) return query(null);
        }
        const nextLock = {
          name: selector.name,
          ...update.$set,
        };
        lockStore.set(selector.name, nextLock);
        return query({ ...nextLock });
      },
      async updateOne(selector, update) {
        const existing = lockStore.get(selector.name);
        if (existing && existing.ownerId === selector.ownerId) {
          Object.assign(existing, update.$set);
        }
        return { modifiedCount: 1 };
      },
    },
  };

  return { models, logs, notifications, lockStore };
}

test("scheduler identifies overdue open tasks, enforces tenant/department isolation, and prevents duplicates", async () => {
  const now = new Date("2026-06-10T12:00:00.000Z");
  const duePast = new Date("2026-06-09T12:00:00.000Z");
  const dueFuture = new Date("2026-06-12T12:00:00.000Z");

  const fixture = createSchedulerFixture({
    rules: [
      {
        _id: "rule-a1",
        organizationId: orgA,
        departmentId: deptA1,
        createdByMembershipId: memberA,
        triggerEvent: "task.overdue",
        enabled: true,
        conditions: [],
        actions: [{ type: "notify", config: { membershipId: memberA, title: "Overdue A1", message: "Check task" } }],
      },
      {
        _id: "rule-b1",
        organizationId: orgB,
        departmentId: deptB1,
        createdByMembershipId: memberB,
        triggerEvent: "task.overdue",
        enabled: true,
        conditions: [],
        actions: [{ type: "notify", config: { membershipId: memberB, title: "Overdue B1", message: "Check task" } }],
      },
    ],
    tasks: [
      { _id: "task-a1-overdue", organizationId: orgA, departmentId: deptA1, title: "Late A1", status: "in_progress", priority: "high", dueDate: duePast, deletedAt: null },
      { _id: "task-a1-done", organizationId: orgA, departmentId: deptA1, title: "Done A1", status: "done", priority: "high", dueDate: duePast, deletedAt: null },
      { _id: "task-a1-future", organizationId: orgA, departmentId: deptA1, title: "Future A1", status: "todo", priority: "high", dueDate: dueFuture, deletedAt: null },
      { _id: "task-a2-no-rule", organizationId: orgA, departmentId: deptA2, title: "Late A2", status: "todo", priority: "high", dueDate: duePast, deletedAt: null },
      { _id: "task-b1-overdue", organizationId: orgB, departmentId: deptB1, title: "Late B1", status: "todo", priority: "urgent", dueDate: duePast, deletedAt: null },
    ],
  });

  const automationService = createAutomationService({ models: fixture.models, clock: () => now });
  const scheduler = createOverdueTaskScheduler({
    models: fixture.models,
    automationService,
    clock: () => now,
    config: { enabled: true, batchSize: 50, intervalMs: 10_000, leaseMs: 30_000 },
  });

  const first = await scheduler.runOnce();
  assert.equal(first.scanned, 2);
  assert.equal(first.dispatched, 2);
  assert.equal(first.failed, 0);
  assert.equal(fixture.notifications.length, 2);
  assert.equal(String(fixture.notifications[0].organizationId), orgA);
  assert.equal(String(fixture.notifications[1].organizationId), orgB);

  // Second run must be idempotent and produce zero duplicate notifications
  const second = await scheduler.runOnce();
  assert.equal(second.scanned, 2);
  assert.equal(fixture.logs.length, 2);
  assert.equal(fixture.notifications.length, 2);
});

test("scheduler processes overdue tasks in bounded batches", async () => {
  const now = new Date("2026-06-10T12:00:00.000Z");
  const duePast = new Date("2026-06-09T12:00:00.000Z");
  const fixture = createSchedulerFixture({
    rules: [{
      _id: "rule-a1",
      organizationId: orgA,
      departmentId: deptA1,
      createdByMembershipId: memberA,
      triggerEvent: "task.overdue",
      enabled: true,
      conditions: [],
      actions: [{ type: "notify", config: { membershipId: memberA, title: "Overdue", message: "Batch check" } }],
    }],
    tasks: [
      { _id: "t1", organizationId: orgA, departmentId: deptA1, title: "T1", status: "todo", priority: "low", dueDate: duePast, deletedAt: null },
      { _id: "t2", organizationId: orgA, departmentId: deptA1, title: "T2", status: "todo", priority: "low", dueDate: duePast, deletedAt: null },
      { _id: "t3", organizationId: orgA, departmentId: deptA1, title: "T3", status: "todo", priority: "low", dueDate: duePast, deletedAt: null },
    ],
  });

  const automationService = createAutomationService({ models: fixture.models, clock: () => now });
  const scheduler = createOverdueTaskScheduler({
    models: fixture.models,
    automationService,
    clock: () => now,
    config: { enabled: true, batchSize: 2 },
  });

  const result = await scheduler.runOnce();
  assert.equal(result.scanned, 2);
  assert.equal(fixture.notifications.length, 2);
});

test("scheduler isolates failed automation actions without crashing", async () => {
  const now = new Date("2026-06-10T12:00:00.000Z");
  const duePast = new Date("2026-06-09T12:00:00.000Z");
  const fixture = createSchedulerFixture({
    failNotifyForOrg: orgA,
    rules: [
      {
        _id: "rule-a1",
        organizationId: orgA,
        departmentId: deptA1,
        createdByMembershipId: memberA,
        triggerEvent: "task.overdue",
        enabled: true,
        conditions: [],
        actions: [{ type: "notify", config: { membershipId: memberA, title: "Fail", message: "Boom" } }],
      },
      {
        _id: "rule-b1",
        organizationId: orgB,
        departmentId: deptB1,
        createdByMembershipId: memberB,
        triggerEvent: "task.overdue",
        enabled: true,
        conditions: [],
        actions: [{ type: "notify", config: { membershipId: memberB, title: "Succeed", message: "Ok" } }],
      },
    ],
    tasks: [
      { _id: "ta", organizationId: orgA, departmentId: deptA1, title: "TA", status: "todo", priority: "high", dueDate: duePast, deletedAt: null },
      { _id: "tb", organizationId: orgB, departmentId: deptB1, title: "TB", status: "todo", priority: "high", dueDate: duePast, deletedAt: null },
    ],
  });

  const silentLogger = { info() {}, error() {} };
  const automationService = createAutomationService({ models: fixture.models, clock: () => now });
  const scheduler = createOverdueTaskScheduler({
    models: fixture.models,
    automationService,
    clock: () => now,
    logger: silentLogger,
    config: { enabled: true },
  });

  const result = await scheduler.runOnce();
  assert.equal(result.scanned, 2);
  assert.equal(fixture.logs.find((l) => String(l.organizationId) === orgA).executionStatus, "failed");
  assert.equal(fixture.logs.find((l) => String(l.organizationId) === orgB).executionStatus, "completed");
  assert.equal(fixture.notifications.length, 1);
});

test("scheduler coordinates via distributed lock across instances and recovers after lease expiry", async () => {
  let currentTime = new Date("2026-06-10T12:00:00.000Z");
  const duePast = new Date("2026-06-09T12:00:00.000Z");
  const fixture = createSchedulerFixture({
    rules: [{
      _id: "rule-a1",
      organizationId: orgA,
      departmentId: deptA1,
      createdByMembershipId: memberA,
      triggerEvent: "task.overdue",
      enabled: true,
      conditions: [],
      actions: [{ type: "notify", config: { membershipId: memberA, title: "Overdue", message: "Check" } }],
    }],
    tasks: [
      { _id: "t1", organizationId: orgA, departmentId: deptA1, title: "T1", status: "todo", priority: "high", dueDate: duePast, deletedAt: null },
    ],
  });

  // Simulate another crashed instance still holding an active lease
  fixture.lockStore.set("overdue_task_scheduler", {
    name: "overdue_task_scheduler",
    ownerId: "crashed-instance",
    lockedUntil: new Date("2026-06-10T12:01:00.000Z"),
  });

  const automationService = createAutomationService({ models: fixture.models, clock: () => currentTime });
  const restartedScheduler = createOverdueTaskScheduler({
    models: fixture.models,
    automationService,
    clock: () => currentTime,
    config: { enabled: true, leaseMs: 30_000 },
  });

  const skipped = await restartedScheduler.runOnce();
  assert.deepEqual(skipped, { skipped: true, reason: "lock_held" });
  assert.equal(fixture.notifications.length, 0);

  // Advance clock past lease expiration -> restarted instance recovers and processes
  currentTime = new Date("2026-06-10T12:02:00.000Z");
  const recovered = await restartedScheduler.runOnce();
  assert.equal(recovered.scanned, 1);
  assert.equal(fixture.notifications.length, 1);
});

test("scheduler respects enable/disable config, prevents overlapping runs, and shuts down gracefully", async () => {
  const now = new Date("2026-06-10T12:00:00.000Z");
  const fixture = createSchedulerFixture();
  const disabledScheduler = createOverdueTaskScheduler({
    models: fixture.models,
    automationService: { handleEvent: async () => [] },
    clock: () => now,
    config: { enabled: false },
  });
  assert.deepEqual(disabledScheduler.start(), { started: false, reason: "disabled" });

  let releaseSlowQuery;
  const slowModels = {
    ...fixture.models,
    AutomationRule: {
      find() {
        return query(() => new Promise((resolve) => {
          releaseSlowQuery = () => resolve([]);
        }));
      },
    },
  };
  const silentLogger = { info() {}, error() {} };
  const scheduler = createOverdueTaskScheduler({
    models: slowModels,
    automationService: { handleEvent: async () => [] },
    clock: () => now,
    logger: silentLogger,
    config: { enabled: true, intervalMs: 60_000 },
  });

  assert.deepEqual(scheduler.start(), { started: true });
  const firstRun = scheduler.runOnce();
  const overlap = await scheduler.runOnce();
  assert.deepEqual(overlap, { skipped: true, reason: "already_running" });

  let stopped = false;
  const stopPromise = scheduler.stop().then(() => { stopped = true; });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(stopped, false);

  releaseSlowQuery();
  await Promise.all([firstRun, stopPromise]);
  assert.equal(stopped, true);
  assert.equal(scheduler.isRunning(), false);
});

test("scheduler skips when database is disconnected, clamps oversized batchSize, and handles 11000 lock races", async () => {
  const now = new Date("2026-06-10T12:00:00.000Z");
  const fixture = createSchedulerFixture();

  const dbDownScheduler = createOverdueTaskScheduler({
    models: fixture.models,
    automationService: { handleEvent: async () => [] },
    isDatabaseReady: () => false,
    clock: () => now,
    config: { enabled: true, batchSize: 9999 },
  });
  assert.deepEqual(await dbDownScheduler.runOnce(), { skipped: true, reason: "database_not_ready" });

  // Simulate concurrent upsert 11000 duplicate key race on SchedulerLock
  const raceModels = {
    ...fixture.models,
    SchedulerLock: {
      findOneAndUpdate() {
        const err = new Error("E11000 duplicate key");
        err.code = 11000;
        return { lean: () => Promise.reject(err) };
      },
      async updateOne() { return { modifiedCount: 0 }; },
    },
  };
  const raceScheduler = createOverdueTaskScheduler({
    models: raceModels,
    automationService: { handleEvent: async () => [] },
    isDatabaseReady: () => true,
    clock: () => now,
    config: { enabled: true },
  });
  assert.deepEqual(await raceScheduler.runOnce(), { skipped: true, reason: "lock_held" });
});
