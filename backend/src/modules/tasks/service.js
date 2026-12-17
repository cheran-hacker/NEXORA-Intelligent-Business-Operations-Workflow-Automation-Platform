import mongoose from "mongoose";
import { HttpError } from "../../middleware/errors.js";
import { hasPermission } from "../auth/permissions.js";
import { escapeRegex, pageResult, parsePage, parseSearch } from "../shared/query.js";
import { scopedByDepartments } from "../shared/tenant.js";

const TASK_FIELDS = new Set(["projectId", "title", "description", "status", "priority", "dueDate", "assignedToMembershipId", "dependsOnTaskIds"]);
const TASK_UPDATE_FIELDS = new Set(["title", "description", "status", "priority", "dueDate", "assignedToMembershipId", "dependsOnTaskIds"]);
const TASK_STATUSES = new Set(["todo", "in_progress", "blocked", "done"]);
const TASK_PRIORITIES = new Set(["low", "medium", "high", "urgent"]);
const SORT_FIELDS = new Set(["title", "status", "priority", "dueDate", "createdAt", "updatedAt"]);

function assertFields(values, partial = false, allowedFields = TASK_FIELDS) {
  const keys = Object.keys(values || {});
  if ((!partial && (!keys.includes("projectId") || !keys.includes("title")))
    || !keys.length || keys.some((key) => !allowedFields.has(key))) {
    throw new HttpError(400, "INVALID_TASK_FIELDS", "Provide a project, title, description, status, priority, due date, or assignee only.");
  }
}

function parseDate(value) {
  if (value === undefined || value === null || value === "") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new HttpError(400, "INVALID_TASK_DATE", "Task due date must be a valid date.");
  return date;
}

function snapshot(value) {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  if (value?._id) return String(value._id);
  if (mongoose.isValidObjectId(value)) return String(value);
  return value;
}

function changedFields(current, changes) {
  return Object.entries(changes)
    .filter(([field, value]) => String(snapshot(current[field])) !== String(snapshot(value)))
    .map(([field, value]) => ({ field, from: snapshot(current[field]), to: snapshot(value) }));
}

export function createTaskService({ models, onEvent = async () => {}, clock = () => new Date() }) {
  function canManage(tenant) {
    return hasPermission(tenant?.role, "projects:manage");
  }

  function taskScope(tenant, { automation = false } = {}) {
    const filter = {
      organizationId: tenant.organizationId,
      deletedAt: null,
      ...scopedByDepartments(tenant, "departmentId"),
    };
    if (!canManage(tenant) && !automation) filter.assignedToMembershipId = tenant.membership._id;
    return filter;
  }

  async function findProject(tenant, projectId) {
    if (!mongoose.isValidObjectId(projectId)) throw new HttpError(400, "INVALID_PROJECT", "Choose a valid project.");
    const project = await models.Project.findOne({
      _id: projectId,
      organizationId: tenant.organizationId,
      archivedAt: null,
      ...scopedByDepartments(tenant, "departmentId"),
    }).select("_id departmentId");
    if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found in your authorized scope.");
    return project;
  }

  async function validateAssignee(tenant, assigneeId, departmentId) {
    if (assigneeId == null || assigneeId === "") return null;
    if (!mongoose.isValidObjectId(assigneeId)) throw new HttpError(400, "INVALID_ASSIGNEE", "Assignee membership ID is invalid.");
    const member = await models.Membership.findOne({
      _id: assigneeId,
      organizationId: tenant.organizationId,
      status: "active",
      departmentIds: departmentId,
    }).select("_id");
    if (!member) throw new HttpError(400, "ASSIGNEE_OUT_OF_SCOPE", "Assignee must be an active member of this organization and department.");
    return member._id;
  }

  async function validateRoleAssignee(tenant, roleId, departmentId) {
    if (!mongoose.isValidObjectId(roleId)) throw new HttpError(400, "INVALID_ASSIGNEE_ROLE", "Assignee role ID is invalid.");
    const role = await models.Role.findOne({
      _id: roleId,
      organizationId: tenant.organizationId,
    }).select("_id permissions");
    if (!role || !hasPermission(role, "tasks:read")) {
      throw new HttpError(400, "ASSIGNEE_ROLE_OUT_OF_SCOPE", "Choose an organization role with task access.");
    }
    const member = await models.Membership.findOne({
      organizationId: tenant.organizationId,
      roleId: role._id,
      status: "active",
      departmentIds: departmentId,
    }).select("_id");
    if (!member) throw new HttpError(400, "ASSIGNEE_ROLE_EMPTY", "No active member with that role is assigned to the task department.");
    return member._id;
  }

  async function validateDependencies(tenant, taskId, rawIds) {
    if (rawIds === undefined) return undefined;
    if (!Array.isArray(rawIds) || rawIds.length > 25) {
      throw new HttpError(400, "INVALID_TASK_DEPENDENCY", "A task can depend on at most 25 tasks.");
    }
    const uniqueIds = [...new Set(rawIds.map(String))];
    for (const id of uniqueIds) {
      if (!mongoose.isValidObjectId(id)) {
        throw new HttpError(400, "INVALID_TASK_DEPENDENCY", "Dependency task ID is invalid.");
      }
      if (taskId && String(taskId) === id) {
        throw new HttpError(400, "CIRCULAR_TASK_DEPENDENCY", "A task cannot depend on itself.");
      }
    }
    if (!uniqueIds.length) return [];

    const existingDeps = await models.Task.find({
      _id: { $in: uniqueIds },
      organizationId: tenant.organizationId,
      deletedAt: null,
    }).select("_id dependsOnTaskIds").lean();
    if (existingDeps.length !== uniqueIds.length) {
      throw new HttpError(400, "DEPENDENCY_OUT_OF_SCOPE", "All dependency tasks must exist in this organization.");
    }

    if (taskId) {
      const targetId = String(taskId);
      const visited = new Set();
      let frontier = existingDeps.flatMap((d) => (d.dependsOnTaskIds || []).map(String));
      let depth = 0;
      while (frontier.length && depth < 25 && visited.size < 250) {
        if (frontier.includes(targetId)) {
          throw new HttpError(400, "CIRCULAR_TASK_DEPENDENCY", "This dependency would create a circular task chain.");
        }
        const nextIds = frontier.filter((id) => !visited.has(id));
        for (const id of nextIds) visited.add(id);
        if (!nextIds.length) break;
        const nextTasks = await models.Task.find({
          _id: { $in: nextIds.slice(0, 50) },
          organizationId: tenant.organizationId,
          deletedAt: null,
        }).select("_id dependsOnTaskIds").lean();
        frontier = nextTasks.flatMap((t) => (t.dependsOnTaskIds || []).map(String));
        depth += 1;
      }
    }

    return existingDeps.map((d) => d._id);
  }

  async function recordHistory(tenant, taskId, action, changes) {
    await models.TaskHistory.create({
      organizationId: tenant.organizationId,
      taskId,
      actorMembershipId: tenant.membership._id,
      action,
      changes,
    });
  }

  async function notifyAssignee(tenant, task, assignedToMembershipId, type) {
    if (!models.Notification || !assignedToMembershipId
      || String(assignedToMembershipId) === String(tenant.membership._id)) return;
    await models.Notification.create({
      organizationId: tenant.organizationId,
      recipientMembershipId: assignedToMembershipId,
      actorMembershipId: tenant.membership._id,
      type,
      title: type === "task_assigned" ? "Task assigned to you" : "Task updated",
      message: type === "task_assigned"
        ? `You were assigned "${task.title}".`
        : `"${task.title}" was updated.`,
      resourceType: "task",
      resourceId: task._id,
    });
  }

  async function list(tenant, query) {
    const { page, limit, skip } = parsePage(query);
    const filter = taskScope(tenant);
    if (query.projectId) {
      if (!mongoose.isValidObjectId(query.projectId)) throw new HttpError(400, "INVALID_ID", "Project ID is invalid.");
      filter.projectId = query.projectId;
    }
    if (query.departmentId) {
      if (!mongoose.isValidObjectId(query.departmentId)) throw new HttpError(400, "INVALID_ID", "Department ID is invalid.");
      const visible = tenant.membership?.departmentIds?.map(String) || [];
      if (!canManage(tenant) && !visible.includes(query.departmentId)) return pageResult([], 0, page, limit);
      filter.departmentId = query.departmentId;
    }
    if (query.status) {
      if (!TASK_STATUSES.has(query.status)) throw new HttpError(400, "INVALID_TASK_STATUS", "Task status is invalid.");
      filter.status = query.status;
    }
    if (query.priority) {
      if (!TASK_PRIORITIES.has(query.priority)) throw new HttpError(400, "INVALID_TASK_PRIORITY", "Task priority is invalid.");
      filter.priority = query.priority;
    }
    if (query.assigneeId) {
      if (!mongoose.isValidObjectId(query.assigneeId)) throw new HttpError(400, "INVALID_ID", "Assignee ID is invalid.");
      if (canManage(tenant)) filter.assignedToMembershipId = query.assigneeId;
    }
    const searchTerm = parseSearch(query.search);
    if (searchTerm) {
      const search = new RegExp(escapeRegex(searchTerm), "i");
      filter.$or = [{ title: search }, { description: search }];
    }
    const sortBy = SORT_FIELDS.has(query.sortBy) ? query.sortBy : "updatedAt";
    const sortDirection = query.sortOrder === "asc" ? 1 : -1;
    const [items, total] = await Promise.all([
      models.Task.find(filter)
        .populate({ path: "projectId", select: "name status" })
        .populate({ path: "departmentId", select: "name code" })
        .populate({ path: "assignedToMembershipId", select: "userId", populate: { path: "userId", select: "displayName email" } })
        .sort({ [sortBy]: sortDirection, _id: -1 }).skip(skip).limit(limit).lean(),
      models.Task.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  }

  async function get(tenant, taskId, query = {}) {
    if (!mongoose.isValidObjectId(taskId)) throw new HttpError(400, "INVALID_ID", "Task ID is invalid.");
    const task = await models.Task.findOne({ _id: taskId, ...taskScope(tenant) })
      .populate({ path: "projectId", select: "name status" })
      .populate({ path: "departmentId", select: "name code" })
      .populate({ path: "assignedToMembershipId", select: "userId", populate: { path: "userId", select: "displayName email" } })
      .lean();
    if (!task) throw new HttpError(404, "TASK_NOT_FOUND", "Task not found in your authorized scope.");
    const { page, limit, skip } = parsePage(query);
    const historyFilter = {
      organizationId: tenant.organizationId,
      taskId: task._id,
    };
    const [historyItems, historyTotal] = await Promise.all([
      models.TaskHistory.find(historyFilter).populate({
        path: "actorMembershipId",
        select: "userId",
        populate: { path: "userId", select: "displayName email" },
      }).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      models.TaskHistory.countDocuments(historyFilter),
    ]);
    return { task, history: pageResult(historyItems, historyTotal, page, limit) };
  }

  async function createTask(tenant, values, {
    workflowExecutionId = null,
    workflowNodeId = null,
    assignedRoleId = null,
    fromWorkflow = false,
    fromAutomation = false,
    automationDepth = 0,
    automationLogId = null,
    automationActionIndex = null,
  } = {}) {
    if (fromWorkflow ? !hasPermission(tenant?.role, "workflows:execute") : (!canManage(tenant) && !fromAutomation)) {
      throw new HttpError(403, "FORBIDDEN", "You do not have permission to create this task.");
    }
    if (fromAutomation && mongoose.isValidObjectId(automationLogId) && Number.isInteger(automationActionIndex)) {
      const existing = await models.Task.findOne({
        organizationId: tenant.organizationId,
        automationLogId,
        automationActionIndex,
      });
      if (existing) return existing;
    }
    assertFields(values);
    if (values.status !== undefined && !TASK_STATUSES.has(values.status)) throw new HttpError(400, "INVALID_TASK_STATUS", "Task status is invalid.");
    if (values.priority !== undefined && !TASK_PRIORITIES.has(values.priority)) throw new HttpError(400, "INVALID_TASK_PRIORITY", "Task priority is invalid.");
    const project = await findProject(tenant, values.projectId);
    const dueDate = parseDate(values.dueDate);
    const assignedToMembershipId = assignedRoleId
      ? await validateRoleAssignee(tenant, assignedRoleId, project.departmentId)
      : await validateAssignee(tenant, values.assignedToMembershipId, project.departmentId);
    const dependsOnTaskIds = await validateDependencies(tenant, null, values.dependsOnTaskIds);
    let task;
    try {
      task = await models.Task.create({
        organizationId: tenant.organizationId,
        projectId: project._id,
        departmentId: project.departmentId,
        createdByMembershipId: tenant.membership._id,
        assignedToMembershipId,
        dependsOnTaskIds: dependsOnTaskIds || [],
        workflowExecutionId,
        workflowNodeId,
        automationLogId: fromAutomation ? automationLogId : null,
        automationActionIndex: fromAutomation ? automationActionIndex : null,
        title: values.title.trim(),
        description: values.description?.trim() || "",
        status: values.status || "todo",
        priority: values.priority || "medium",
        dueDate,
        completedAt: values.status === "done" ? clock() : null,
      });
    } catch (error) {
      if (fromAutomation && error?.code === 11000) {
        const existing = await models.Task.findOne({
          organizationId: tenant.organizationId,
          automationLogId,
          automationActionIndex,
        });
        if (existing) return existing;
      }
      throw error;
    }
    await recordHistory(tenant, task._id, "created", [
      { field: "title", from: null, to: task.title },
      { field: "status", from: null, to: task.status },
      { field: "priority", from: null, to: task.priority },
      { field: "assignedToMembershipId", from: null, to: snapshot(task.assignedToMembershipId) },
    ]);
    await notifyAssignee(tenant, task, task.assignedToMembershipId, "task_assigned");
    await onEvent(tenant, "task.created", {
      task: { _id: task._id, status: task.status, priority: task.priority, title: task.title },
      departmentId: task.departmentId,
      automationDepth,
      eventKey: `${task._id}:${task.version || 0}:task.created`,
    });
    return task;
  }

  async function create(tenant, values, options = {}) {
    return createTask(tenant, values, {
      fromAutomation: options.automation === true,
      automationDepth: options.automationDepth || 0,
      automationLogId: options.automationLogId || null,
      automationActionIndex: options.automationActionIndex ?? null,
    });
  }

  async function createFromWorkflow(tenant, values, { executionId, nodeId, automationDepth = 0 } = {}) {
    if (!hasPermission(tenant?.role, "workflows:execute")) {
      throw new HttpError(403, "FORBIDDEN", "You do not have permission to create workflow tasks.");
    }
    if (!mongoose.isValidObjectId(executionId) || typeof nodeId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(nodeId)) {
      throw new HttpError(400, "INVALID_WORKFLOW_TASK_REFERENCE", "Workflow task execution reference is invalid.");
    }
    const existing = await models.Task.findOne({
      organizationId: tenant.organizationId,
      workflowExecutionId: executionId,
      workflowNodeId: nodeId,
    });
    if (existing) return existing;

    const { assignedRoleId, ...taskValues } = values;
    try {
      return await createTask(tenant, taskValues, {
        workflowExecutionId: executionId,
        workflowNodeId: nodeId,
        assignedRoleId,
        fromWorkflow: true,
        automationDepth,
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      const task = await models.Task.findOne({
        organizationId: tenant.organizationId,
        workflowExecutionId: executionId,
        workflowNodeId: nodeId,
      });
      if (!task) throw error;
      return task;
    }
  }

  async function update(tenant, taskId, values, options = {}) {
    assertFields(values, true, TASK_UPDATE_FIELDS);
    if (!mongoose.isValidObjectId(taskId)) throw new HttpError(400, "INVALID_ID", "Task ID is invalid.");
    if (values.status !== undefined && !TASK_STATUSES.has(values.status)) throw new HttpError(400, "INVALID_TASK_STATUS", "Task status is invalid.");
    if (values.priority !== undefined && !TASK_PRIORITIES.has(values.priority)) throw new HttpError(400, "INVALID_TASK_PRIORITY", "Task priority is invalid.");

    const filter = { _id: taskId, ...taskScope(tenant, { automation: options.automation === true }) };
    const current = await models.Task.findOne(filter);
    if (!current) throw new HttpError(404, "TASK_NOT_FOUND", "Task not found in your authorized scope.");
    const manager = canManage(tenant) || options.automation === true;
    if (!manager) {
      if (String(current.assignedToMembershipId) !== String(tenant.membership._id)
        || Object.keys(values).some((field) => field !== "status")) {
        throw new HttpError(403, "TASK_UPDATE_RESTRICTED", "Members may only update the status of tasks assigned to them.");
      }
    }

    const changes = {};
    for (const field of ["title", "description", "priority"]) {
      if (values[field] !== undefined) changes[field] = values[field].trim();
    }
    if (values.status !== undefined && values.status !== current.status) {
      changes.status = values.status;
      changes.completedAt = values.status === "done" ? clock() : null;
    }
    if (values.dueDate !== undefined) changes.dueDate = parseDate(values.dueDate);
    if (values.assignedToMembershipId !== undefined) {
      changes.assignedToMembershipId = await validateAssignee(tenant, values.assignedToMembershipId, current.departmentId);
    }
    if (values.dependsOnTaskIds !== undefined) {
      changes.dependsOnTaskIds = await validateDependencies(tenant, current._id, values.dependsOnTaskIds);
    }

    const historyChanges = changedFields(current, changes);
    if (!historyChanges.length) return current;
    const updated = await models.Task.findOneAndUpdate(
      { ...filter, version: current.version || 0 },
      { $set: changes, $inc: { version: 1 } },
      { new: true, runValidators: true },
    );
    if (!updated) throw new HttpError(409, "TASK_CHANGED_CONCURRENTLY", "This task changed while you were editing it. Reload and try again.");
    const action = historyChanges.some((change) => change.field === "assignedToMembershipId")
      ? "assignment_changed"
      : historyChanges.some((change) => change.field === "status")
        && historyChanges.every((change) => ["status", "completedAt"].includes(change.field))
        ? "status_changed"
        : "updated";
    await recordHistory(tenant, updated._id, action, historyChanges);
    const nextAssignee = updated.assignedToMembershipId;
    const notificationType = historyChanges.some((change) => change.field === "assignedToMembershipId")
      ? "task_assigned"
      : "task_updated";
    await notifyAssignee(tenant, updated, nextAssignee, notificationType);
    if (historyChanges.some((change) => change.field === "status") && updated.status === "done") {
      await onEvent(tenant, "task.completed", {
        task: { _id: updated._id, status: updated.status, priority: updated.priority, title: updated.title },
        departmentId: updated.departmentId,
        automationDepth: options.automationDepth || 0,
        eventKey: `${updated._id}:${updated.version || 0}:task.completed`,
      });
    }
    return updated;
  }

  async function archive(tenant, taskId) {
    if (!canManage(tenant)) throw new HttpError(403, "FORBIDDEN", "Only organization admins and department managers can archive tasks.");
    if (!mongoose.isValidObjectId(taskId)) throw new HttpError(400, "INVALID_ID", "Task ID is invalid.");
    const filter = { _id: taskId, ...taskScope(tenant) };
    const current = await models.Task.findOne(filter);
    if (!current) throw new HttpError(404, "TASK_NOT_FOUND", "Task not found in your authorized scope.");
    const archived = await models.Task.findOneAndUpdate(
      { ...filter, version: current.version || 0 },
      { $set: { deletedAt: clock() }, $inc: { version: 1 } },
      { new: true },
    );
    if (!archived) throw new HttpError(409, "TASK_CHANGED_CONCURRENTLY", "This task changed before it could be archived. Reload and try again.");
    await recordHistory(tenant, archived._id, "deleted", [{ field: "deletedAt", from: null, to: snapshot(archived.deletedAt) }]);
    return archived;
  }

  return { list, get, create, createFromWorkflow, update, archive };
}

