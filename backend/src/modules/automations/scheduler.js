import { randomUUID } from "node:crypto";

const DEFAULT_INTERVAL_MS = 60_000;
const DEFAULT_BATCH_SIZE = 100;
const DEFAULT_LEASE_MS = 120_000;

export function createOverdueTaskScheduler({
  models,
  automationService,
  isDatabaseReady = () => true,
  clock = () => new Date(),
  logger = console,
  config = {},
} = {}) {
  const enabled = Boolean(config.enabled);
  const intervalMs = Number.isInteger(config.intervalMs) && config.intervalMs >= 5_000
    ? config.intervalMs
    : DEFAULT_INTERVAL_MS;
  const batchSize = Number.isInteger(config.batchSize) && config.batchSize >= 1 && config.batchSize <= 500
    ? config.batchSize
    : DEFAULT_BATCH_SIZE;
  const leaseMs = Number.isInteger(config.leaseMs) && config.leaseMs >= 10_000
    ? config.leaseMs
    : DEFAULT_LEASE_MS;
  const lockName = config.lockName || "overdue_task_scheduler";
  const ownerId = randomUUID();

  let timer = null;
  let stopping = false;
  let activePromise = null;

  async function acquireLock(now) {
    if (!models?.SchedulerLock) return true;
    try {
      const lock = await models.SchedulerLock.findOneAndUpdate(
        {
          name: lockName,
          $or: [
            { lockedUntil: { $lte: now } },
            { ownerId },
          ],
        },
        {
          $set: {
            ownerId,
            lockedUntil: new Date(now.getTime() + leaseMs),
            lastRunAt: now,
          },
          $setOnInsert: { name: lockName },
        },
        { upsert: true, new: true },
      ).lean();
      return Boolean(lock && lock.ownerId === ownerId);
    } catch (error) {
      if (error?.code === 11000) return false;
      throw error;
    }
  }

  async function releaseLock(now, errorMessage = null) {
    if (!models?.SchedulerLock) return;
    try {
      await models.SchedulerLock.updateOne(
        { name: lockName, ownerId },
        {
          $set: {
            lockedUntil: now,
            lastCompletedAt: now,
            lastError: errorMessage ? String(errorMessage).slice(0, 300) : null,
          },
        },
      );
    } catch (error) {
      logger.error("NEXORA overdue scheduler lock release failed:", error.message);
    }
  }

  async function executeCycle() {
    const now = clock();
    let lockAcquired = false;
    let runError = null;
    try {
      lockAcquired = await acquireLock(now);
      if (!lockAcquired) {
        return { skipped: true, reason: "lock_held" };
      }

      const rules = await models.AutomationRule.find({
        triggerEvent: "task.overdue",
        enabled: true,
      }).select("organizationId departmentId createdByMembershipId").lean();

      if (!rules.length) {
        return { scanned: 0, dispatched: 0, failed: 0 };
      }

      const orgDepartments = new Map();
      for (const rule of rules) {
        const orgKey = String(rule.organizationId);
        if (!orgDepartments.has(orgKey)) {
          orgDepartments.set(orgKey, {
            organizationId: rule.organizationId,
            departments: new Map(),
          });
        }
        const deptKey = String(rule.departmentId);
        if (!orgDepartments.get(orgKey).departments.has(deptKey)) {
          orgDepartments.get(orgKey).departments.set(deptKey, rule.createdByMembershipId);
        }
      }

      let scanned = 0;
      let dispatched = 0;
      let failed = 0;
      let remaining = batchSize;

      for (const { organizationId, departments } of orgDepartments.values()) {
        if (remaining <= 0 || stopping) break;
        const departmentIds = [...departments.keys()];
        const tasks = await models.Task.find({
          organizationId,
          departmentId: { $in: departmentIds },
          deletedAt: null,
          dueDate: { $lt: now },
          status: { $ne: "done" },
        }).sort({ dueDate: 1, _id: 1 }).limit(remaining).lean();

        scanned += tasks.length;
        remaining -= tasks.length;

        for (const task of tasks) {
          if (stopping) break;
          const actorMembershipId = departments.get(String(task.departmentId));
          const tenant = {
            organizationId: task.organizationId,
            membership: {
              _id: actorMembershipId,
              departmentIds: [task.departmentId],
            },
            role: {
              name: "System Scheduler",
              permissions: ["automations:manage", "projects:manage", "tasks:manage", "workflows:execute"],
            },
          };

          try {
            const results = await automationService.handleEvent(tenant, "task.overdue", {
              task: {
                _id: task._id,
                status: task.status,
                priority: task.priority,
                title: task.title,
              },
              departmentId: task.departmentId,
              eventKey: `${task._id}:overdue:${new Date(task.dueDate).toISOString()}`,
            });
            dispatched += results.length;
          } catch (error) {
            failed += 1;
            logger.error("NEXORA overdue scheduler task dispatch failed:", error.message);
          }
        }
      }

      return { scanned, dispatched, failed };
    } catch (error) {
      runError = error.message;
      logger.error("NEXORA overdue scheduler cycle failed:", error.message);
      return { scanned: 0, dispatched: 0, failed: 1, error: error.message };
    } finally {
      if (lockAcquired) {
        await releaseLock(clock(), runError);
      }
    }
  }

  async function runOnce() {
    if (stopping) return { skipped: true, reason: "stopping" };
    if (activePromise) return { skipped: true, reason: "already_running" };
    if (!isDatabaseReady()) return { skipped: true, reason: "database_not_ready" };

    const promise = executeCycle();
    activePromise = promise;
    try {
      return await promise;
    } finally {
      if (activePromise === promise) {
        activePromise = null;
      }
    }
  }

  function start() {
    if (!enabled) {
      return { started: false, reason: "disabled" };
    }
    if (timer) {
      return { started: true, alreadyRunning: true };
    }
    stopping = false;
    timer = setInterval(() => {
      void runOnce();
    }, intervalMs);
    if (typeof timer.unref === "function") {
      timer.unref();
    }
    logger.info(`NEXORA overdue task scheduler enabled (interval=${intervalMs}ms, batch=${batchSize}).`);
    return { started: true };
  }

  async function stop() {
    stopping = true;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (activePromise) {
      await activePromise;
    }
  }

  return {
    ownerId,
    start,
    stop,
    runOnce,
    isRunning: () => Boolean(activePromise),
    isEnabled: () => enabled,
  };
}
