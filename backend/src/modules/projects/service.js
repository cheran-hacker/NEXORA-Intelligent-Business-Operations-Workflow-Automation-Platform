import mongoose from "mongoose";
import { HttpError } from "../../middleware/errors.js";
import { hasPermission } from "../auth/permissions.js";
import { escapeRegex, pageResult, parsePage, parseSearch } from "../shared/query.js";
import { scopedByDepartments } from "../shared/tenant.js";

const PROJECT_FIELDS = new Set(["name", "description", "departmentId", "status", "startDate", "dueDate"]);
const PROJECT_STATUSES = new Set(["planned", "in_progress", "on_hold", "completed"]);
const SORT_FIELDS = new Set(["name", "status", "startDate", "dueDate", "createdAt", "updatedAt"]);

function assertFields(values, partial = false) {
  const keys = Object.keys(values || {});
  if ((!partial && (!keys.includes("name") || !keys.includes("departmentId")))
    || !keys.length || keys.some((key) => !PROJECT_FIELDS.has(key))) {
    throw new HttpError(400, "INVALID_PROJECT_FIELDS", "Provide only a project name, description, department, status, and schedule.");
  }
}

function parseDate(value, name) {
  if (value === undefined || value === null || value === "") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new HttpError(400, "INVALID_PROJECT_DATE", `${name} must be a valid date.`);
  return date;
}

function assertDateRange(startDate, dueDate) {
  if (startDate && dueDate && dueDate < startDate) {
    throw new HttpError(400, "INVALID_PROJECT_SCHEDULE", "Project due date must be on or after its start date.");
  }
}

export function createProjectService({ models }) {
  function canManage(tenant) {
    if (!hasPermission(tenant?.role, "projects:manage")) {
      throw new HttpError(403, "FORBIDDEN", "You do not have permission to manage projects.");
    }
  }

  function projectScope(tenant) {
    return {
      organizationId: tenant.organizationId,
      archivedAt: null,
      ...scopedByDepartments(tenant, "departmentId"),
    };
  }

  async function validateDepartment(tenant, departmentId) {
    if (!mongoose.isValidObjectId(departmentId)) throw new HttpError(400, "INVALID_DEPARTMENT", "Choose a valid department.");
    const department = await models.Department.findOne({
      _id: departmentId,
      organizationId: tenant.organizationId,
      ...scopedByDepartments(tenant, "_id"),
    }).select("_id");
    if (!department) throw new HttpError(404, "DEPARTMENT_NOT_FOUND", "Department not found in your authorized organization scope.");
  }

  async function list(tenant, query) {
    const { page, limit, skip } = parsePage(query);
    const filter = projectScope(tenant);
    if (query.status) {
      if (!PROJECT_STATUSES.has(query.status)) throw new HttpError(400, "INVALID_PROJECT_STATUS", "Project status is invalid.");
      filter.status = query.status;
    }
    if (query.departmentId) {
      if (!mongoose.isValidObjectId(query.departmentId)) throw new HttpError(400, "INVALID_ID", "Department ID is invalid.");
      const visibleIds = tenant.membership?.departmentIds?.map(String) || [];
      if (visibleIds.length && !visibleIds.includes(query.departmentId) && !hasPermission(tenant.role, "organization:manage")) {
        return pageResult([], 0, page, limit);
      }
      filter.departmentId = query.departmentId;
    }
    const searchTerm = parseSearch(query.search);
    if (searchTerm) {
      const search = new RegExp(escapeRegex(searchTerm), "i");
      filter.$or = [{ name: search }, { description: search }];
    }
    const sortBy = SORT_FIELDS.has(query.sortBy) ? query.sortBy : "updatedAt";
    const sortDirection = query.sortOrder === "asc" ? 1 : -1;
    const [items, total] = await Promise.all([
      models.Project.find(filter)
        .populate({ path: "departmentId", select: "name code" })
        .sort({ [sortBy]: sortDirection, _id: -1 }).skip(skip).limit(limit).lean(),
      models.Project.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  }

  async function get(tenant, projectId) {
    if (!mongoose.isValidObjectId(projectId)) throw new HttpError(400, "INVALID_ID", "Project ID is invalid.");
    const project = await models.Project.findOne({ _id: projectId, ...projectScope(tenant) })
      .populate({ path: "departmentId", select: "name code" }).lean();
    if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found in your authorized scope.");
    return project;
  }

  async function create(tenant, values) {
    canManage(tenant);
    assertFields(values);
    if (values.status !== undefined && !PROJECT_STATUSES.has(values.status)) {
      throw new HttpError(400, "INVALID_PROJECT_STATUS", "Project status is invalid.");
    }
    const startDate = parseDate(values.startDate, "Start date");
    const dueDate = parseDate(values.dueDate, "Due date");
    assertDateRange(startDate, dueDate);
    await validateDepartment(tenant, values.departmentId);
    return models.Project.create({
      organizationId: tenant.organizationId,
      departmentId: values.departmentId,
      createdByMembershipId: tenant.membership._id,
      name: values.name.trim(),
      description: values.description?.trim() || "",
      status: values.status || "planned",
      startDate,
      dueDate,
    });
  }

  async function update(tenant, projectId, values) {
    canManage(tenant);
    assertFields(values, true);
    if (!mongoose.isValidObjectId(projectId)) throw new HttpError(400, "INVALID_ID", "Project ID is invalid.");
    if (values.status !== undefined && !PROJECT_STATUSES.has(values.status)) {
      throw new HttpError(400, "INVALID_PROJECT_STATUS", "Project status is invalid.");
    }
    const filter = { _id: projectId, ...projectScope(tenant) };
    const current = await models.Project.findOne(filter).select("startDate dueDate departmentId status");
    if (!current) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found in your authorized scope.");
    if (values.status === "completed" && current.status !== "completed") {
      const unfinishedTasks = await models.Task.countDocuments({
        organizationId: tenant.organizationId,
        projectId,
        deletedAt: null,
        status: { $ne: "done" },
      });
      if (unfinishedTasks) throw new HttpError(409, "PROJECT_HAS_UNFINISHED_TASKS", "Complete or archive all active tasks before completing this project.");
    }

    const changes = {};
    if (values.name !== undefined) changes.name = values.name.trim();
    if (values.description !== undefined) changes.description = values.description.trim();
    if (values.status !== undefined) changes.status = values.status;
    if (values.departmentId !== undefined) {
      await validateDepartment(tenant, values.departmentId);
      if (String(values.departmentId) !== String(current.departmentId)) {
        const taskCount = await models.Task.countDocuments({
          organizationId: tenant.organizationId,
          projectId,
        });
        if (taskCount) throw new HttpError(409, "PROJECT_HAS_TASKS", "Reassign or archive all project tasks before changing its department.");
      }
      changes.departmentId = values.departmentId;
    }
    const startDate = values.startDate === undefined ? current.startDate : parseDate(values.startDate, "Start date");
    const dueDate = values.dueDate === undefined ? current.dueDate : parseDate(values.dueDate, "Due date");
    assertDateRange(startDate, dueDate);
    if (values.startDate !== undefined) changes.startDate = startDate;
    if (values.dueDate !== undefined) changes.dueDate = dueDate;

    const project = await models.Project.findOneAndUpdate(
      filter,
      { $set: changes },
      { new: true, runValidators: true },
    ).populate({ path: "departmentId", select: "name code" }).lean();
    if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found in your authorized scope.");
    return project;
  }

  async function archive(tenant, projectId) {
    canManage(tenant);
    if (!mongoose.isValidObjectId(projectId)) throw new HttpError(400, "INVALID_ID", "Project ID is invalid.");
    const filter = { _id: projectId, ...projectScope(tenant) };
    const project = await models.Project.findOne(filter).select("_id");
    if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found in your authorized scope.");
    const activeTasks = await models.Task.countDocuments({
      organizationId: tenant.organizationId,
      projectId: project._id,
      deletedAt: null,
    });
    if (activeTasks) throw new HttpError(409, "PROJECT_HAS_ACTIVE_TASKS", "Complete, reassign, or archive its tasks before archiving this project.");
    const archived = await models.Project.findOneAndUpdate(
      filter,
      { $set: { archivedAt: new Date() } },
      { new: true },
    ).lean();
    if (!archived) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found in your authorized scope.");
    return archived;
  }

  return { list, get, create, update, archive };
}

