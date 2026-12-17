import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { HttpError } from "../../middleware/errors.js";
import { BUILT_IN_ROLES } from "../auth/permissions.js";
import { escapeRegex, pageResult, parsePage, parseSearch } from "../shared/query.js";
import { isOrganizationAdministrator, visibleDepartmentIds } from "../shared/tenant.js";

const INVITATION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const MEMBER_FIELDS = new Set(["email", "roleId", "departmentIds", "status"]);

function hashInviteToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

function allowedDepartmentIds(tenant, requestedIds) {
  if (!Array.isArray(requestedIds) || requestedIds.some((id) => !mongoose.isValidObjectId(id))) {
    throw new HttpError(400, "INVALID_DEPARTMENTS", "Department IDs must be a list of valid IDs.");
  }
  const requested = [...new Set(requestedIds.map(String))];
  const scoped = visibleDepartmentIds(tenant);
  if (scoped !== null && requested.some((id) => !scoped.includes(id))) {
    throw new HttpError(403, "DEPARTMENT_SCOPE_RESTRICTED", "You can only manage people in your assigned departments.");
  }
  return requested;
}

export function createPeopleService({ models, clock = () => new Date() }) {
  async function list(tenant, query) {
    const { page, limit, skip } = parsePage(query);
    const filter = { organizationId: tenant.organizationId, status: { $in: ["active", "suspended"] } };
    const scope = visibleDepartmentIds(tenant);
    if (scope !== null) filter.departmentIds = { $in: scope };

    if (query.status && !["active", "suspended"].includes(query.status)) {
      throw new HttpError(400, "INVALID_FILTER", "Membership status must be active or suspended.");
    }
    if (query.status) filter.status = query.status;
    if (query.departmentId) {
      if (!mongoose.isValidObjectId(query.departmentId)) throw new HttpError(400, "INVALID_ID", "Department ID is invalid.");
      if (scope !== null && !scope.includes(query.departmentId)) return pageResult([], 0, page, limit);
      filter.departmentIds = query.departmentId;
    }
    const searchTerm = parseSearch(query.search);
    if (searchTerm) {
      const search = new RegExp(escapeRegex(searchTerm), "i");
      const matchingUsers = await models.User.find({ $or: [{ email: search }, { displayName: search }] }).select("_id").lean();
      filter.userId = { $in: matchingUsers.map((user) => user._id) };
    }

    const [items, total] = await Promise.all([
      models.Membership.find(filter)
        .populate({ path: "userId", select: "email displayName status" })
        .populate({ path: "roleId", select: "name permissions builtIn" })
        .populate({ path: "departmentIds", select: "name code" })
        .sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      models.Membership.countDocuments(filter),
    ]);
    return pageResult(items.filter((item) => item.userId), total, page, limit);
  }

  async function validateAssignment(tenant, roleId, departmentIds, { allowManagerRole = false } = {}) {
    if (!mongoose.isValidObjectId(roleId)) throw new HttpError(400, "INVALID_ROLE", "Role ID is invalid.");
    const role = await models.Role.findOne({ _id: roleId, organizationId: tenant.organizationId }).lean();
    if (!role) throw new HttpError(404, "ROLE_NOT_FOUND", "Role not found in this organization.");
    if (!isOrganizationAdministrator(tenant) && role.name !== "Employee / Faculty" && !allowManagerRole) {
      throw new HttpError(403, "ROLE_ASSIGNMENT_FORBIDDEN", "Managers may only assign the Employee / Faculty role.");
    }

    const scopedIds = allowedDepartmentIds(tenant, departmentIds);
    const found = scopedIds.length
      ? await models.Department.find({
        _id: { $in: scopedIds },
        organizationId: tenant.organizationId,
      }).select("_id").lean()
      : [];
    if (found.length !== scopedIds.length) {
      throw new HttpError(400, "INVALID_DEPARTMENTS", "One or more departments do not belong to this organization.");
    }
    return { role, departmentIds: scopedIds };
  }

  async function addMember(tenant, values) {
    if (Object.keys(values).some((key) => !MEMBER_FIELDS.has(key))
      || !values.email || !values.roleId || !Array.isArray(values.departmentIds)) {
      throw new HttpError(400, "INVALID_MEMBER_FIELDS", "Provide email, roleId, and departmentIds only.");
    }
    if (values.status && values.status !== "active") {
      throw new HttpError(400, "INVALID_MEMBER_STATUS", "New memberships must start active.");
    }
    const { role, departmentIds } = await validateAssignment(tenant, values.roleId, values.departmentIds);
    const user = await models.User.findOne({ email: values.email.toLowerCase().trim(), status: "active" })
      .select("_id email displayName");
    if (!user) throw new HttpError(404, "ACCOUNT_NOT_FOUND", "No active NEXORA account uses this email; send an organization invitation instead.");

    const membership = await models.Membership.create({
      organizationId: tenant.organizationId,
      userId: user._id,
      roleId: role._id,
      departmentIds,
      status: "active",
    });
    await createMemberNotification(tenant, membership, user.displayName);
    return membership;
  }

  async function createMemberNotification(tenant, membership, displayName) {
    if (!models.Notification) return;
    await models.Notification.create({
      organizationId: tenant.organizationId,
      recipientMembershipId: membership._id,
      actorMembershipId: tenant.membership._id,
      type: "member_added",
      title: "Organization membership added",
      message: `${displayName} has been added to your organization.`,
      resourceType: "membership",
      resourceId: membership._id,
    });
  }

  async function invite(tenant, values) {
    const allowed = new Set(["email", "roleId", "departmentIds"]);
    if (Object.keys(values).some((key) => !allowed.has(key))
      || typeof values.email !== "string" || !values.roleId || !Array.isArray(values.departmentIds)) {
      throw new HttpError(400, "INVALID_INVITATION_FIELDS", "Provide email, roleId, and departmentIds only.");
    }
    const email = values.email.toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      throw new HttpError(400, "INVALID_EMAIL", "Enter a valid email address.");
    }
    const { role, departmentIds } = await validateAssignment(tenant, values.roleId, values.departmentIds);
    if (await models.User.exists({ email })) {
      throw new HttpError(409, "ACCOUNT_ALREADY_EXISTS", "This email already has an account; add it as a member instead.");
    }
    const activeInvite = await models.Invitation.findOne({
      organizationId: tenant.organizationId,
      email,
      status: "pending",
      expiresAt: { $gt: clock() },
    });
    if (activeInvite) throw new HttpError(409, "INVITATION_ALREADY_PENDING", "An invitation is already pending for this email.");

    const token = randomBytes(32).toString("base64url");
    const invitation = await models.Invitation.create({
      organizationId: tenant.organizationId,
      email,
      roleId: role._id,
      departmentIds,
      createdByMembershipId: tenant.membership._id,
      tokenHash: hashInviteToken(token),
      expiresAt: new Date(clock().getTime() + INVITATION_LIFETIME_MS),
      status: "pending",
    });
    return { invitation, token };
  }

  async function listInvitations(tenant, query) {
    const { page, limit, skip } = parsePage(query);
    const filter = { organizationId: tenant.organizationId };
    const scope = visibleDepartmentIds(tenant);
    if (scope !== null) filter.departmentIds = { $in: scope };
    if (query.status) {
      if (!["pending", "accepted", "revoked"].includes(query.status)) {
        throw new HttpError(400, "INVALID_FILTER", "Invitation status is invalid.");
      }
      filter.status = query.status;
    }
    const [items, total] = await Promise.all([
      models.Invitation.find(filter)
        .select("-tokenHash")
        .populate({ path: "roleId", select: "name" })
        .populate({ path: "departmentIds", select: "name code" })
        .sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      models.Invitation.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  }

  async function updateMember(tenant, membershipId, values) {
    if (!mongoose.isValidObjectId(membershipId)) throw new HttpError(400, "INVALID_ID", "Membership ID is invalid.");
    const allowed = new Set(["roleId", "departmentIds", "status"]);
    if (!Object.keys(values).length || Object.keys(values).some((key) => !allowed.has(key))) {
      throw new HttpError(400, "INVALID_MEMBER_FIELDS", "Update roleId, departmentIds, or status only.");
    }

    const scope = visibleDepartmentIds(tenant);
    const filter = { _id: membershipId, organizationId: tenant.organizationId, status: { $in: ["active", "suspended"] } };
    if (scope !== null) filter.departmentIds = { $in: scope };
    const member = await models.Membership.findOne(filter).populate({ path: "roleId", select: "name" });
    if (!member) throw new HttpError(404, "MEMBERSHIP_NOT_FOUND", "Member not found in your authorized department scope.");

    const isAdmin = isOrganizationAdministrator(tenant);
    const changes = {};
    if (values.roleId !== undefined || values.departmentIds !== undefined) {
      const roleId = values.roleId || member.roleId._id;
      const departmentIds = values.departmentIds || member.departmentIds.map(String);
      const assignment = await validateAssignment(tenant, roleId, departmentIds);
      if (!isAdmin && member.roleId.name !== "Employee / Faculty") {
        throw new HttpError(403, "ROLE_ASSIGNMENT_FORBIDDEN", "Managers cannot modify privileged memberships.");
      }
      if (values.roleId !== undefined) changes.roleId = assignment.role._id;
      if (values.departmentIds !== undefined) changes.departmentIds = assignment.departmentIds;
    }
    if (values.status !== undefined) {
      if (!["active", "suspended"].includes(values.status)) {
        throw new HttpError(400, "INVALID_MEMBER_STATUS", "Membership status must be active or suspended.");
      }
      if (!isAdmin && member.roleId.name !== "Employee / Faculty") {
        throw new HttpError(403, "ROLE_ASSIGNMENT_FORBIDDEN", "Managers cannot suspend privileged memberships.");
      }
      changes.status = values.status;
    }
    const updated = await models.Membership.findOneAndUpdate(
      { _id: member._id, organizationId: tenant.organizationId, ...scopeFilter(scope) },
      { $set: changes },
      { new: true, runValidators: true },
    ).populate({ path: "userId", select: "email displayName status" })
      .populate({ path: "roleId", select: "name permissions" }).lean();
    if (!updated) throw new HttpError(404, "MEMBERSHIP_NOT_FOUND", "Member not found.");
    if (models.Department && (
      updated.status !== "active"
      || !updated.roleId?.permissions?.includes("departments:manage")
    )) {
      await models.Department.updateMany(
        { organizationId: tenant.organizationId, managerMembershipId: updated._id },
        { $set: { managerMembershipId: null } },
      );
    } else if (models.Department && Array.isArray(values.departmentIds)) {
      await models.Department.updateMany(
        {
          organizationId: tenant.organizationId,
          managerMembershipId: updated._id,
          _id: { $nin: updated.departmentIds },
        },
        { $set: { managerMembershipId: null } },
      );
    }
    return updated;
  }

  async function removeMember(tenant, membershipId) {
    if (!mongoose.isValidObjectId(membershipId)) throw new HttpError(400, "INVALID_ID", "Membership ID is invalid.");
    const scope = visibleDepartmentIds(tenant);
    const filter = {
      _id: membershipId,
      organizationId: tenant.organizationId,
      status: { $in: ["active", "suspended"] },
      ...scopeFilter(scope),
    };
    const member = await models.Membership.findOne(filter).populate({ path: "roleId", select: "name" });
    if (!member) throw new HttpError(404, "MEMBERSHIP_NOT_FOUND", "Member not found in your authorized department scope.");
    if (!isOrganizationAdministrator(tenant) && member.roleId.name !== "Employee / Faculty") {
      throw new HttpError(403, "ROLE_ASSIGNMENT_FORBIDDEN", "Managers cannot remove privileged memberships.");
    }
    if (models.Department) {
      await models.Department.updateMany(
        { organizationId: tenant.organizationId, managerMembershipId: member._id },
        { $set: { managerMembershipId: null } },
      );
    }
    await models.Membership.deleteOne(filter);
    return { id: String(member._id), email: member.userId?.email };
  }

  async function revokeInvitation(tenant, invitationId) {
    if (!mongoose.isValidObjectId(invitationId)) throw new HttpError(400, "INVALID_ID", "Invitation ID is invalid.");
    const filter = {
      _id: invitationId,
      organizationId: tenant.organizationId,
      status: "pending",
      ...scopeFilter(visibleDepartmentIds(tenant)),
    };
    const invitation = await models.Invitation.findOneAndUpdate(
      filter,
      { $set: { status: "revoked" } },
      { new: true },
    ).select("-tokenHash").lean();
    if (!invitation) throw new HttpError(404, "INVITATION_NOT_FOUND", "Pending invitation not found.");
    return invitation;
  }

  return { list, addMember, invite, listInvitations, updateMember, removeMember, revokeInvitation };
}

function scopeFilter(scope) {
  return scope === null ? {} : { departmentIds: { $in: scope } };
}

export const invitationRoleOptions = Object.freeze(Object.keys(BUILT_IN_ROLES));
export { hashInviteToken };
