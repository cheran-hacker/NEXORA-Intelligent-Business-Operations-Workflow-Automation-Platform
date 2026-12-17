import mongoose from "mongoose";
import { HttpError } from "../../middleware/errors.js";
import { PERMISSIONS } from "../auth/permissions.js";

const PERMISSION_SET = new Set(PERMISSIONS);

function validateRole(values, partial = false) {
  const allowedFields = new Set(["name", "permissions"]);
  const keys = Object.keys(values || {});
  if ((!partial && (!keys.includes("name") || !keys.includes("permissions")))
    || keys.some((key) => !allowedFields.has(key))) {
    throw new HttpError(400, "INVALID_FIELDS", "Provide a role name and permission list only.");
  }
  if (values.name !== undefined
    && (typeof values.name !== "string" || values.name.trim().length < 2 || values.name.trim().length > 80)) {
    throw new HttpError(400, "INVALID_ROLE_NAME", "Role name must be between 2 and 80 characters.");
  }
  if (values.permissions !== undefined
    && (!Array.isArray(values.permissions) || values.permissions.some((permission) => !PERMISSION_SET.has(permission)))) {
    throw new HttpError(400, "INVALID_PERMISSIONS", "One or more permissions are not supported.");
  }
  if (values.permissions && new Set(values.permissions).size !== values.permissions.length) {
    throw new HttpError(400, "DUPLICATE_PERMISSIONS", "Permission values must be unique.");
  }
}

export function createRoleService({ models }) {
  async function list(organizationId) {
    return models.Role.find({ organizationId }).sort({ builtIn: -1, name: 1 }).lean();
  }

  async function create(organizationId, values) {
    validateRole(values);
    return models.Role.create({
      organizationId,
      name: values.name.trim(),
      permissions: [...values.permissions],
      builtIn: false,
    });
  }

  async function update(organizationId, roleId, values) {
    if (!mongoose.isValidObjectId(roleId)) throw new HttpError(400, "INVALID_ID", "Role ID is invalid.");
    validateRole(values, true);
    const changes = {};
    if (values.name !== undefined) changes.name = values.name.trim();
    if (values.permissions !== undefined) changes.permissions = [...values.permissions];
    if (!Object.keys(changes).length) throw new HttpError(400, "EMPTY_UPDATE", "Provide at least one role field to update.");

    const role = await models.Role.findOneAndUpdate({
      _id: roleId,
      organizationId,
      builtIn: false,
    }, { $set: changes }, { new: true, runValidators: true }).lean();
    if (!role) throw new HttpError(404, "CUSTOM_ROLE_NOT_FOUND", "Custom role not found.");
    return role;
  }

  async function remove(organizationId, roleId) {
    if (!mongoose.isValidObjectId(roleId)) throw new HttpError(400, "INVALID_ID", "Role ID is invalid.");
    const assigned = await models.Membership.exists({ organizationId, roleId });
    const invited = models.Invitation
      ? await models.Invitation.exists({ organizationId, roleId, status: "pending", expiresAt: { $gt: new Date() } })
      : false;
    if (assigned || invited) throw new HttpError(409, "ROLE_IN_USE", "Reassign members and revoke pending invitations before deleting this role.");

    const role = await models.Role.findOneAndDelete({
      _id: roleId,
      organizationId,
      builtIn: false,
    }).lean();
    if (!role) throw new HttpError(404, "CUSTOM_ROLE_NOT_FOUND", "Custom role not found.");
    return role;
  }

  return { list, create, update, remove };
}
