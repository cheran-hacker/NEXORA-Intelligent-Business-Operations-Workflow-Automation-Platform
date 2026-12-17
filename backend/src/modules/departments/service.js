import mongoose from "mongoose";
import { HttpError } from "../../middleware/errors.js";
import { hasPermission } from "../auth/permissions.js";
import { escapeRegex, pageResult, parsePage, parseSearch } from "../shared/query.js";
import { isOrganizationAdministrator, scopedByDepartments } from "../shared/tenant.js";

const DEPARTMENT_FIELDS = new Set(["name", "code", "description", "parentDepartmentId", "managerMembershipId"]);

function assertFields(values, allowed = DEPARTMENT_FIELDS) {
  const keys = Object.keys(values || {});
  if (!keys.length || keys.some((key) => !allowed.has(key))) {
    throw new HttpError(400, "INVALID_FIELDS", "The request contains missing or unsupported department fields.");
  }
}

function validOptionalId(value) {
  return value == null || value === "" || mongoose.isValidObjectId(value);
}

async function assertParentIsNotDescendant(Department, organizationId, parentId, departmentId) {
  let currentId = parentId;
  const visited = new Set();
  while (currentId) {
    const key = String(currentId);
    if (key === String(departmentId) || visited.has(key)) {
      throw new HttpError(400, "DEPARTMENT_HIERARCHY_CYCLE", "A department cannot be moved under itself or one of its descendants.");
    }
    visited.add(key);
    const parent = await Department.findOne({ _id: currentId, organizationId }).select("parentDepartmentId");
    if (!parent) throw new HttpError(404, "PARENT_DEPARTMENT_NOT_FOUND", "Parent department not found in this organization.");
    currentId = parent.parentDepartmentId;
  }
}

export function createDepartmentService({ models }) {
  async function list(tenant, query) {
    const { page, limit, skip } = parsePage(query);
    const filter = { organizationId: tenant.organizationId, ...scopedByDepartments(tenant, "_id") };
    const searchTerm = parseSearch(query.search);
    if (searchTerm) {
      const search = new RegExp(escapeRegex(searchTerm), "i");
      filter.$or = [{ name: search }, { code: search }, { description: search }];
    }

    const sortFields = new Set(["name", "code", "createdAt", "updatedAt"]);
    const sortBy = sortFields.has(query.sortBy) ? query.sortBy : "name";
    const sortDirection = query.sortOrder === "desc" ? -1 : 1;
    const [items, total] = await Promise.all([
      models.Department.find(filter)
        .populate({ path: "managerMembershipId", select: "userId", populate: { path: "userId", select: "displayName email" } })
        .populate({ path: "parentDepartmentId", select: "name code" })
        .sort({ [sortBy]: sortDirection, _id: 1 }).skip(skip).limit(limit).lean(),
      models.Department.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  }

  async function create(tenant, values) {
    assertFields(values);
    if (!validOptionalId(values.parentDepartmentId) || !validOptionalId(values.managerMembershipId)) {
      throw new HttpError(400, "INVALID_REFERENCE", "Department references must be valid IDs.");
    }
    if (values.parentDepartmentId) {
      const parent = await models.Department.findOne({
        _id: values.parentDepartmentId,
        organizationId: tenant.organizationId,
      }).select("_id");
      if (!parent) throw new HttpError(404, "PARENT_DEPARTMENT_NOT_FOUND", "Parent department not found in this organization.");
    }
    if (values.managerMembershipId) {
      const manager = await models.Membership.findOne({
        _id: values.managerMembershipId,
        organizationId: tenant.organizationId,
        status: "active",
      }).populate({ path: "roleId", select: "name" });
      if (!manager || !hasPermission(manager.roleId, "departments:manage")) {
        throw new HttpError(400, "INVALID_DEPARTMENT_MANAGER", "Select an active organization member with department-management permission.");
      }
    }
    const department = await models.Department.create({
      organizationId: tenant.organizationId,
      name: values.name.trim(),
      code: values.code.trim().toUpperCase(),
      description: values.description?.trim() || "",
      parentDepartmentId: values.parentDepartmentId || null,
      managerMembershipId: values.managerMembershipId || null,
    });
    if (department.managerMembershipId) {
      await models.Membership.updateOne(
        { _id: department.managerMembershipId, organizationId: tenant.organizationId },
        { $addToSet: { departmentIds: department._id } },
      );
    }
    return department.toObject();
  }

  async function update(tenant, departmentId, values) {
    assertFields(values);
    if (!mongoose.isValidObjectId(departmentId)) throw new HttpError(400, "INVALID_ID", "Department ID is invalid.");

    const isAdmin = isOrganizationAdministrator(tenant);
    const allowed = isAdmin ? DEPARTMENT_FIELDS : new Set(["name", "code", "description"]);
    if (Object.keys(values).some((key) => !allowed.has(key))) {
      throw new HttpError(403, "DEPARTMENT_SCOPE_RESTRICTED", "Managers may only edit details for their assigned departments.");
    }

    const changes = {};
    for (const field of ["name", "description"]) {
      if (values[field] !== undefined) changes[field] = values[field].trim();
    }
    if (values.code !== undefined) changes.code = values.code.trim().toUpperCase();
    if (isAdmin && values.parentDepartmentId !== undefined) {
      if (!validOptionalId(values.parentDepartmentId) || String(values.parentDepartmentId) === String(departmentId)) {
        throw new HttpError(400, "INVALID_PARENT_DEPARTMENT", "Choose a valid, different parent department.");
      }
      if (values.parentDepartmentId) {
        await assertParentIsNotDescendant(
          models.Department,
          tenant.organizationId,
          values.parentDepartmentId,
          departmentId,
        );
      }
      changes.parentDepartmentId = values.parentDepartmentId || null;
    }

    const filter = {
      _id: departmentId,
      organizationId: tenant.organizationId,
      ...scopedByDepartments(tenant, "_id"),
    };
    const currentDepartment = values.managerMembershipId !== undefined
      ? await models.Department.findOne(filter).select("managerMembershipId")
      : null;
    if (values.managerMembershipId !== undefined) {
      if (!validOptionalId(values.managerMembershipId)) {
        throw new HttpError(400, "INVALID_DEPARTMENT_MANAGER", "Manager membership ID is invalid.");
      }
      if (values.managerMembershipId) {
        const manager = await models.Membership.findOne({
          _id: values.managerMembershipId,
          organizationId: tenant.organizationId,
          status: "active",
        }).populate({ path: "roleId", select: "permissions" });
        if (!manager || !hasPermission(manager.roleId, "departments:manage")) {
          throw new HttpError(400, "INVALID_DEPARTMENT_MANAGER", "Select an active organization member with department-management permission.");
        }
      }
      changes.managerMembershipId = values.managerMembershipId || null;
    }
    const department = await models.Department.findOneAndUpdate(
      filter,
      { $set: changes },
      { new: true, runValidators: true },
    ).lean();
    if (!department) throw new HttpError(404, "DEPARTMENT_NOT_FOUND", "Department not found in your authorized scope.");
    if (values.managerMembershipId !== undefined) {
      if (currentDepartment?.managerMembershipId
        && String(currentDepartment.managerMembershipId) !== String(values.managerMembershipId)) {
        await models.Membership.updateOne(
          { _id: currentDepartment.managerMembershipId, organizationId: tenant.organizationId },
          { $pull: { departmentIds: department._id } },
        );
      }
      if (department.managerMembershipId) {
        await models.Membership.updateOne(
          { _id: department.managerMembershipId, organizationId: tenant.organizationId },
          { $addToSet: { departmentIds: department._id } },
        );
      }
    }
    return department;
  }

  async function remove(tenant, departmentId) {
    if (!mongoose.isValidObjectId(departmentId)) throw new HttpError(400, "INVALID_ID", "Department ID is invalid.");
    const filter = { _id: departmentId, organizationId: tenant.organizationId };
    const [children, members, invitations] = await Promise.all([
      models.Department.countDocuments({ organizationId: tenant.organizationId, parentDepartmentId: departmentId }),
      models.Membership.countDocuments({ organizationId: tenant.organizationId, departmentIds: departmentId }),
      models.Invitation?.countDocuments
        ? models.Invitation.countDocuments({
          organizationId: tenant.organizationId,
          departmentIds: departmentId,
          status: "pending",
          expiresAt: { $gt: new Date() },
        })
        : 0,
    ]);
    if (children || members || invitations) {
      throw new HttpError(409, "DEPARTMENT_IN_USE", "Reassign its child departments and members before deleting this department.");
    }
    const department = await models.Department.findOneAndDelete({
      ...filter,
      ...scopedByDepartments(tenant, "_id"),
    }).lean();
    if (!department) throw new HttpError(404, "DEPARTMENT_NOT_FOUND", "Department not found in your authorized scope.");
    return department;
  }

  return { list, create, update, remove };
}

