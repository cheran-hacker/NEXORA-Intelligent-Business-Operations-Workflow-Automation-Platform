import mongoose from "mongoose";
import { HttpError } from "../../middleware/errors.js";

const TRIGGERS = new Set([
  "task.created", "task.completed", "task.overdue",
  "approval.approved", "approval.rejected", "workflow.completed",
]);
const CONDITION_FIELDS = new Set([
  "task.status", "task.priority", "task.title", "approval.status", "workflow.executionStatus",
]);
const OPERATORS = new Set(["equals", "not_equals", "greater_than", "less_than", "contains"]);
const ACTION_TYPES = new Set(["create_task", "update_task_status", "assign_task", "notify", "start_workflow"]);
const TASK_STATUSES = new Set(["todo", "in_progress", "blocked", "done"]);
const PRIORITIES = new Set(["low", "medium", "high", "urgent"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validId(value) {
  return mongoose.isValidObjectId(value);
}

function onlyKeys(value, allowed) {
  return isRecord(value) && Object.keys(value).every((key) => allowed.includes(key));
}

export function validateAutomationRule(input) {
  if (!isRecord(input) || !onlyKeys(input, ["name", "description", "departmentId", "triggerEvent", "conditions", "actions", "enabled"])
    || typeof input.name !== "string" || input.name.trim().length < 2 || input.name.length > 160
    || (input.description != null && (typeof input.description !== "string" || input.description.length > 2000))
    || !validId(input.departmentId) || !TRIGGERS.has(input.triggerEvent)
    || !Array.isArray(input.conditions) || input.conditions.length > 10
    || !Array.isArray(input.actions) || input.actions.length < 1 || input.actions.length > 5
    || (input.enabled !== undefined && typeof input.enabled !== "boolean")) {
    throw new HttpError(400, "INVALID_AUTOMATION_RULE", "Provide a rule name, department, supported trigger, conditions, and one to five actions.");
  }
  const conditions = input.conditions.map((condition) => {
    if (!onlyKeys(condition, ["field", "operator", "value"]) || !CONDITION_FIELDS.has(condition.field)
      || !OPERATORS.has(condition.operator) || !["string", "number", "boolean"].includes(typeof condition.value)
      || (["greater_than", "less_than"].includes(condition.operator) && typeof condition.value !== "number")
      || (condition.operator === "contains" && typeof condition.value !== "string")) {
      throw new HttpError(400, "INVALID_AUTOMATION_CONDITION", "Conditions must use supported fields and scalar operators.");
    }
    return { field: condition.field, operator: condition.operator, value: condition.value };
  });
  const actions = input.actions.map((action) => {
    if (!onlyKeys(action, ["type", "config"]) || !ACTION_TYPES.has(action.type) || !isRecord(action.config)) {
      throw new HttpError(400, "INVALID_AUTOMATION_ACTION", "Automation action type or configuration is invalid.");
    }
    const config = action.config;
    if (action.type === "create_task") {
      if (!onlyKeys(config, ["projectId", "title", "description", "priority", "assignedToMembershipId"])
        || !validId(config.projectId) || typeof config.title !== "string" || config.title.trim().length < 2
        || config.title.length > 180 || (config.description != null && (typeof config.description !== "string" || config.description.length > 3000))
        || (config.priority != null && !PRIORITIES.has(config.priority))
        || (config.assignedToMembershipId != null && !validId(config.assignedToMembershipId))) {
        throw new HttpError(400, "INVALID_AUTOMATION_ACTION", "Create-task actions need a valid project and task title.");
      }
    } else if (action.type === "update_task_status") {
      if (!onlyKeys(config, ["status"]) || !TASK_STATUSES.has(config.status)) {
        throw new HttpError(400, "INVALID_AUTOMATION_ACTION", "Task status actions need a supported status.");
      }
    } else if (action.type === "assign_task") {
      if (!onlyKeys(config, ["membershipId"]) || !validId(config.membershipId)) {
        throw new HttpError(400, "INVALID_AUTOMATION_ACTION", "Task assignment actions need a valid member.");
      }
    } else if (action.type === "notify") {
      if (!onlyKeys(config, ["membershipId", "title", "message"])
        || !validId(config.membershipId) || typeof config.title !== "string" || !config.title.trim()
        || config.title.length > 160 || typeof config.message !== "string" || !config.message.trim()
        || config.message.length > 500) {
        throw new HttpError(400, "INVALID_AUTOMATION_ACTION", "Notification actions need a member, title, and message.");
      }
    } else if (!onlyKeys(config, ["workflowId"]) || !validId(config.workflowId)) {
      throw new HttpError(400, "INVALID_AUTOMATION_ACTION", "Start-workflow actions need a valid workflow.");
    }
    return { type: action.type, config: structuredClone(config) };
  });
  if (!["task.created", "task.completed", "task.overdue"].includes(input.triggerEvent)
    && actions.some((action) => ["update_task_status", "assign_task"].includes(action.type))) {
    throw new HttpError(400, "AUTOMATION_ACTION_TRIGGER_MISMATCH", "Task update actions require a task trigger.");
  }
  return {
    name: input.name.trim(),
    description: input.description?.trim() || "",
    departmentId: input.departmentId,
    triggerEvent: input.triggerEvent,
    conditions,
    actions,
    enabled: input.enabled ?? false,
  };
}

function readPath(payload, path) {
  const [root, key] = path.split(".");
  return payload[root]?.[key];
}

export function matchesAutomationConditions(conditions, payload) {
  return conditions.every(({ field, operator, value }) => {
    const actual = readPath(payload, field);
    if (operator === "equals") return actual === value;
    if (operator === "not_equals") return actual !== value;
    if (operator === "greater_than") return typeof actual === "number" && actual > value;
    if (operator === "less_than") return typeof actual === "number" && actual < value;
    if (operator === "contains") return typeof actual === "string" && actual.includes(value);
    return false;
  });
}
