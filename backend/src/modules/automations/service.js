import mongoose from "mongoose";
import { HttpError } from "../../middleware/errors.js";
import { hasPermission } from "../auth/permissions.js";
import { pageResult, parsePage } from "../shared/query.js";
import { scopedByDepartments } from "../shared/tenant.js";
import { matchesAutomationConditions, validateAutomationRule } from "./validation.js";

function isDuplicateKey(error) {
  return error?.code === 11000;
}

export function createAutomationService({
  models,
  taskService,
  workflowService,
  clock = () => new Date(),
}) {
  function canManage(tenant) {
    return hasPermission(tenant?.role, "automations:manage")
      || hasPermission(tenant?.role, "organization:manage");
  }

  function assertManage(tenant) {
    if (!canManage(tenant)) throw new HttpError(403, "FORBIDDEN", "You do not have permission to manage automation rules.");
  }

  async function validateReferences(tenant, rule) {
    const assignedDepartments = (tenant.membership?.departmentIds || []).map(String);
    if (!hasPermission(tenant?.role, "organization:manage") && !assignedDepartments.includes(String(rule.departmentId))) {
      throw new HttpError(404, "DEPARTMENT_NOT_FOUND", "Rule department not found in your authorized scope.");
    }
    const department = await models.Department.findOne({
      _id: rule.departmentId,
      organizationId: tenant.organizationId,
    }).select("_id");
    if (!department) throw new HttpError(404, "DEPARTMENT_NOT_FOUND", "Rule department not found in your authorized scope.");
    for (const { type, config } of rule.actions) {
      if (type === "create_task") {
        const project = await models.Project.findOne({
          _id: config.projectId,
          organizationId: tenant.organizationId,
          departmentId: department._id,
          archivedAt: null,
        }).select("_id");
        if (!project) throw new HttpError(400, "AUTOMATION_PROJECT_OUT_OF_SCOPE", "Create-task actions must use a project in the rule department.");
      }
      if (type === "assign_task" || type === "notify"
        || (type === "create_task" && config.assignedToMembershipId)) {
        const membershipId = type === "assign_task" ? config.membershipId
          : type === "notify" ? config.membershipId : config.assignedToMembershipId;
        const member = await models.Membership.findOne({
          _id: membershipId,
          organizationId: tenant.organizationId,
          status: "active",
          departmentIds: department._id,
        }).select("_id");
        if (!member) throw new HttpError(400, "AUTOMATION_MEMBER_OUT_OF_SCOPE", "Automation actions must reference active members in the rule department.");
      }
      if (type === "start_workflow") {
        const workflow = await models.Workflow.findOne({
          _id: config.workflowId,
          organizationId: tenant.organizationId,
          departmentId: department._id,
          status: "published",
          archivedAt: null,
        }).select("_id currentPublishedVersionId");
        if (!workflow?.currentPublishedVersionId) {
          throw new HttpError(400, "AUTOMATION_WORKFLOW_OUT_OF_SCOPE", "Start-workflow actions must reference a published workflow in the rule department.");
        }
      }
    }
  }

  async function list(tenant, query = {}) {
    assertManage(tenant);
    const { page, limit, skip } = parsePage(query);
    const filter = {
      organizationId: tenant.organizationId,
      ...scopedByDepartments(tenant, "departmentId"),
    };
    if (query.enabled !== undefined) {
      if (!["true", "false"].includes(query.enabled)) throw new HttpError(400, "INVALID_FILTER", "Enabled filter must be true or false.");
      filter.enabled = query.enabled === "true";
    }
    const [items, total] = await Promise.all([
      models.AutomationRule.find(filter).populate({ path: "departmentId", select: "name code" })
        .sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      models.AutomationRule.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  }

  async function create(tenant, values) {
    assertManage(tenant);
    const rule = validateAutomationRule(values);
    await validateReferences(tenant, rule);
    return models.AutomationRule.create({
      ...rule,
      organizationId: tenant.organizationId,
      createdByMembershipId: tenant.membership._id,
      updatedByMembershipId: tenant.membership._id,
    });
  }

  async function update(tenant, ruleId, values) {
    assertManage(tenant);
    if (!mongoose.isValidObjectId(ruleId)) throw new HttpError(400, "INVALID_ID", "Automation rule ID is invalid.");
    const rule = validateAutomationRule(values);
    await validateReferences(tenant, rule);
    const updated = await models.AutomationRule.findOneAndUpdate({
      _id: ruleId,
      organizationId: tenant.organizationId,
      ...scopedByDepartments(tenant, "departmentId"),
    }, {
      $set: { ...rule, updatedByMembershipId: tenant.membership._id },
    }, { new: true, runValidators: true }).lean();
    if (!updated) throw new HttpError(404, "AUTOMATION_RULE_NOT_FOUND", "Automation rule not found in your authorized scope.");
    return updated;
  }

  async function setEnabled(tenant, ruleId, enabled) {
    assertManage(tenant);
    if (!mongoose.isValidObjectId(ruleId) || typeof enabled !== "boolean") {
      throw new HttpError(400, "INVALID_AUTOMATION_STATE", "Provide a valid rule ID and enabled state.");
    }
    const rule = await models.AutomationRule.findOneAndUpdate({
      _id: ruleId,
      organizationId: tenant.organizationId,
      ...scopedByDepartments(tenant, "departmentId"),
    }, {
      $set: { enabled, updatedByMembershipId: tenant.membership._id },
    }, { new: true, runValidators: true }).lean();
    if (!rule) throw new HttpError(404, "AUTOMATION_RULE_NOT_FOUND", "Automation rule not found in your authorized scope.");
    return rule;
  }

  async function logs(tenant, ruleId, query = {}) {
    assertManage(tenant);
    if (!mongoose.isValidObjectId(ruleId)) throw new HttpError(400, "INVALID_ID", "Automation rule ID is invalid.");
    const rule = await models.AutomationRule.findOne({
      _id: ruleId,
      organizationId: tenant.organizationId,
      ...scopedByDepartments(tenant, "departmentId"),
    }).select("_id");
    if (!rule) throw new HttpError(404, "AUTOMATION_RULE_NOT_FOUND", "Automation rule not found in your authorized scope.");
    const { page, limit, skip } = parsePage(query);
    const filter = { organizationId: tenant.organizationId, ruleId: rule._id };
    const [items, total] = await Promise.all([
      models.AutomationLog.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      models.AutomationLog.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  }

  async function saveLog(log, values, statuses = ["running"]) {
    const updated = await models.AutomationLog.findOneAndUpdate({
      _id: log._id,
      organizationId: log.organizationId,
      executionStatus: { $in: statuses },
    }, { $set: values }, { new: true, runValidators: true }).lean();
    if (!updated) throw new HttpError(409, "AUTOMATION_LOG_CHANGED", "Automation execution changed while processing.");
    return updated;
  }

  async function runActions(tenant, rule, log, payload, { retry = false } = {}) {
    const actionHistory = log.actionHistory || [];
    for (let index = 0; index < rule.actions.length; index += 1) {
      const action = rule.actions[index];
      if (actionHistory[index]?.status === "completed") continue;
      const record = {
        actionIndex: index,
        actionType: action.type,
        status: "running",
        result: null,
        error: null,
        completedAt: null,
      };
      actionHistory[index] = record;
      log = await saveLog(log, { executionStatus: "running", actionHistory, errorDetails: null });
      try {
        let result;
        if (action.type === "create_task") {
          result = await taskService.create(tenant, {
            ...action.config,
            projectId: action.config.projectId,
          }, {
            automation: true,
            automationDepth: 1,
            automationLogId: log._id,
            automationActionIndex: index,
          });
        } else if (action.type === "update_task_status" || action.type === "assign_task") {
          const taskId = payload.task?._id;
          if (!taskId) throw new HttpError(409, "AUTOMATION_TASK_REQUIRED", "This action requires a task event.");
          const values = action.type === "update_task_status"
            ? { status: action.config.status }
            : { assignedToMembershipId: action.config.membershipId };
          result = await taskService.update(tenant, taskId, values, { automation: true, automationDepth: 1 });
        } else if (action.type === "notify") {
          result = await models.Notification.create({
            organizationId: tenant.organizationId,
            recipientMembershipId: action.config.membershipId,
            actorMembershipId: tenant.membership._id,
            type: "automation_notification",
            title: action.config.title,
            message: action.config.message,
            resourceType: "automation",
            resourceId: rule._id,
          });
        } else {
          const workflow = await models.Workflow.findOne({
            _id: action.config.workflowId,
            organizationId: tenant.organizationId,
            departmentId: rule.departmentId,
            status: "published",
            archivedAt: null,
          }).select("_id currentPublishedVersionId");
          if (!workflow?.currentPublishedVersionId) {
            throw new HttpError(409, "AUTOMATION_WORKFLOW_UNAVAILABLE", "The published workflow configured by this rule is no longer available.");
          }
          result = await workflowService.execute(tenant, workflow._id, {
            versionId: workflow.currentPublishedVersionId,
            context: {},
            automationDepth: 1,
            idempotencyKey: `auto-${String(rule._id)}-${String(log._id)}`,
          });
        }
        record.status = "completed";
        record.result = result?._id ? { resourceId: String(result._id) } : { status: result?.executionStatus || "completed" };
        record.completedAt = clock();
        log = await saveLog(log, {
          executionStatus: "running",
          actionHistory,
          errorDetails: null,
        });
      } catch (error) {
        record.status = "failed";
        record.error = error instanceof HttpError ? error.message : "The automation action failed.";
        record.completedAt = clock();
        return saveLog(log, {
          executionStatus: "failed",
          actionHistory,
          errorDetails: record.error,
          completedAt: clock(),
        });
      }
    }
    return saveLog(log, {
      executionStatus: "completed",
      actionHistory,
      errorDetails: null,
      completedAt: clock(),
    });
  }

  async function handleEvent(tenant, triggerEvent, payload = {}) {
    if (Number(payload.automationDepth || 0) > 0) return [];
    const departmentId = payload.departmentId;
    if (!mongoose.isValidObjectId(departmentId)) return [];
    const rules = await models.AutomationRule.find({
      organizationId: tenant.organizationId,
      departmentId,
      triggerEvent,
      enabled: true,
    }).lean();
    const results = [];
    for (const rule of rules) {
      if (!matchesAutomationConditions(rule.conditions || [], payload)) continue;
      const resource = payload.task || payload.approval || payload.workflow || payload.execution;
      if (!resource?._id) continue;
      const idempotencyKey = String(payload.eventKey || `${triggerEvent}:${resource._id}`);
      let log;
      try {
        log = await models.AutomationLog.create({
          organizationId: tenant.organizationId,
          departmentId,
          ruleId: rule._id,
          triggerEvent,
          resourceType: payload.task ? "task" : payload.approval ? "approval" : "workflow",
          resourceId: resource._id,
          idempotencyKey,
          executionStatus: "running",
          attempt: 1,
          actionHistory: [],
          triggerSnapshot: structuredClone(payload),
          startedAt: clock(),
        });
      } catch (error) {
        if (!isDuplicateKey(error)) throw error;
        const existing = await models.AutomationLog.findOne({
          organizationId: tenant.organizationId,
          ruleId: rule._id,
          idempotencyKey,
        }).lean();
        results.push(existing);
        continue;
      }
      results.push(await runActions(tenant, rule, log, payload));
    }
    return results;
  }

  async function retry(tenant, logId) {
    assertManage(tenant);
    if (!mongoose.isValidObjectId(logId)) throw new HttpError(400, "INVALID_ID", "Automation log ID is invalid.");
    const log = await models.AutomationLog.findOne({
      _id: logId,
      organizationId: tenant.organizationId,
      ...scopedByDepartments(tenant, "departmentId"),
    }).lean();
    if (!log) throw new HttpError(404, "AUTOMATION_LOG_NOT_FOUND", "Automation execution not found in your authorized scope.");
    if (log.executionStatus !== "failed" || log.attempt >= 3) {
      throw new HttpError(409, "AUTOMATION_NOT_RETRYABLE", "This automation has completed or reached its retry limit.");
    }
    const rule = await models.AutomationRule.findOne({
      _id: log.ruleId,
      organizationId: tenant.organizationId,
      ...scopedByDepartments(tenant, "departmentId"),
    }).lean();
    if (!rule) throw new HttpError(404, "AUTOMATION_RULE_NOT_FOUND", "Automation rule not found in your authorized scope.");
    const pending = await models.AutomationLog.findOneAndUpdate({
      _id: log._id,
      organizationId: tenant.organizationId,
      executionStatus: "failed",
      attempt: log.attempt,
    }, {
      $set: { executionStatus: "running", startedAt: clock(), completedAt: null, errorDetails: null },
      $inc: { attempt: 1 },
    }, { new: true }).lean();
    if (!pending) throw new HttpError(409, "AUTOMATION_RETRY_CONFLICT", "This automation changed before retry could begin.");
    return runActions(tenant, rule, pending, log.triggerSnapshot, { retry: true });
  }

  async function dispatchOverdue(tenant) {
    assertManage(tenant);
    const filter = {
      organizationId: tenant.organizationId,
      deletedAt: null,
      dueDate: { $lt: clock() },
      status: { $ne: "done" },
      ...scopedByDepartments(tenant, "departmentId"),
    };
    const tasks = await models.Task.find(filter).sort({ dueDate: 1, _id: 1 }).limit(501).lean();
    const batch = tasks.slice(0, 500);
    let dispatched = 0;
    for (const task of batch) {
      const results = await handleEvent(tenant, "task.overdue", {
        task: { _id: task._id, status: task.status, priority: task.priority, title: task.title },
        departmentId: task.departmentId,
        eventKey: `${task._id}:overdue:${new Date(task.dueDate).toISOString()}`,
      });
      dispatched += results.length;
    }
    return { scanned: batch.length, dispatched, hasMore: tasks.length > 500 };
  }

  return { list, create, update, setEnabled, logs, retry, handleEvent, dispatchOverdue };
}
