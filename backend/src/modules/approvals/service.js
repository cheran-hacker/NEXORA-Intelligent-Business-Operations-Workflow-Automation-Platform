import mongoose from "mongoose";
import { HttpError } from "../../middleware/errors.js";
import { effectivePermissions, hasPermission } from "../auth/permissions.js";
import { pageResult, parsePage } from "../shared/query.js";
import { scopedByDepartments } from "../shared/tenant.js";

const ASSIGNMENT_TYPES = new Set(["member", "role"]);
const DECISIONS = new Set(["approved", "rejected", "changes_requested"]);

export function createApprovalService({ models, onDecision = async () => {}, onEvent = async () => {}, clock = () => new Date() }) {
  function canManage(tenant) {
    return hasPermission(tenant?.role, "approvals:manage") || hasPermission(tenant?.role, "organization:manage");
  }

  function assertReadPermission(tenant) {
    if (!hasPermission(tenant?.role, "approvals:read") && !hasPermission(tenant?.role, "approvals:decide")) {
      throw new HttpError(403, "FORBIDDEN", "You do not have permission to view approval requests.");
    }
  }

  function validId(value) {
    return mongoose.isValidObjectId(value);
  }

  async function resolveLevels(tenant, departmentId, input) {
    if (!Array.isArray(input) || input.length < 1 || input.length > 5) {
      throw new HttpError(400, "INVALID_APPROVER_LEVELS", "Provide between one and five sequential approver levels.");
    }
    const levels = [];
    for (const [index, rawLevel] of input.entries()) {
      const assignments = Array.isArray(rawLevel) ? rawLevel
        : Array.isArray(rawLevel?.approvers) ? rawLevel.approvers
          : rawLevel?.type ? [rawLevel] : null;
      if (!Array.isArray(assignments) || assignments.length < 1 || assignments.length > 10) {
        throw new HttpError(400, "INVALID_APPROVER_LEVEL", `Approval level ${index + 1} needs one or more approvers.`);
      }
      const membershipIds = new Set();
      for (const assignment of assignments) {
        if (!assignment || !ASSIGNMENT_TYPES.has(assignment.type)) {
          throw new HttpError(400, "INVALID_APPROVER", "Each approver must reference an organization member or role.");
        }
        if (assignment.type === "member") {
          if (!validId(assignment.membershipId)) throw new HttpError(400, "INVALID_APPROVER", "Approver membership ID is invalid.");
          const membership = await models.Membership.findOne({
            _id: assignment.membershipId,
            organizationId: tenant.organizationId,
            status: "active",
            departmentIds: departmentId,
          }).populate({ path: "roleId", select: "permissions builtIn name" });
          if (!membership || !effectivePermissions(membership.roleId).includes("approvals:decide")) {
            throw new HttpError(400, "APPROVER_OUT_OF_SCOPE", "Approvers must be active department members with approval permission.");
          }
          membershipIds.add(String(membership._id));
          continue;
        }
        if (!validId(assignment.roleId)) throw new HttpError(400, "INVALID_APPROVER", "Approver role ID is invalid.");
        const role = await models.Role.findOne({
          _id: assignment.roleId,
          organizationId: tenant.organizationId,
        }).select("_id permissions builtIn name");
        if (!role || !effectivePermissions(role).includes("approvals:decide")) {
          throw new HttpError(400, "APPROVER_ROLE_OUT_OF_SCOPE", "Choose an organization role with approval permission.");
        }
        const members = await models.Membership.find({
          organizationId: tenant.organizationId,
          roleId: role._id,
          status: "active",
          departmentIds: departmentId,
        }).select("_id");
        for (const member of members) membershipIds.add(String(member._id));
      }
      if (!membershipIds.size) {
        throw new HttpError(400, "APPROVER_LEVEL_EMPTY", `Approval level ${index + 1} has no eligible active approvers.`);
      }
      levels.push({
        approverMembershipIds: [...membershipIds],
        status: "pending",
        openedAt: index === 0 ? clock() : null,
        decidedAt: null,
      });
    }
    return levels;
  }

  async function writeAction(tenant, request, action, comments = "", stepIndex = null) {
    return models.ApprovalAction.create({
      organizationId: tenant.organizationId,
      requestId: request._id,
      actorMembershipId: tenant.membership._id,
      action,
      stepIndex,
      revision: request.revision,
      comments,
    });
  }

  async function notify(tenant, request, recipients, type, title, message) {
    if (!models.Notification || !recipients.length) return;
    await models.Notification.insertMany([...new Set(recipients.map(String))]
      .filter((id) => id !== String(tenant.membership._id))
      .map((recipientMembershipId) => ({
        organizationId: tenant.organizationId,
        recipientMembershipId,
        actorMembershipId: tenant.membership._id,
        type,
        title,
        message,
        resourceType: "approval",
        resourceId: request._id,
      })));
  }

  async function createRequest(tenant, values, {
    workflowExecutionId = null,
    workflowNodeId = null,
    automationDepth = 0,
  } = {}) {
    const allowed = new Set(["title", "description", "departmentId", "approverLevels"]);
    if (!values || Object.keys(values).some((key) => !allowed.has(key))
      || typeof values.title !== "string" || values.title.trim().length < 2 || values.title.length > 180
      || (values.description != null && (typeof values.description !== "string" || values.description.length > 3000))
      || !validId(values.departmentId)) {
      throw new HttpError(400, "INVALID_APPROVAL_FIELDS", "Provide a title, optional description, department, and approver levels.");
    }
    const assignedDepartments = (tenant.membership?.departmentIds || []).map(String);
    if (!hasPermission(tenant?.role, "organization:manage") && !assignedDepartments.includes(String(values.departmentId))) {
      throw new HttpError(404, "DEPARTMENT_NOT_FOUND", "Department not found in your authorized scope.");
    }
    const department = await models.Department.findOne({
      _id: values.departmentId,
      organizationId: tenant.organizationId,
    }).select("_id");
    if (!department) throw new HttpError(404, "DEPARTMENT_NOT_FOUND", "Department not found in your authorized scope.");
    const approverSteps = await resolveLevels(tenant, department._id, values.approverLevels);
    const request = await models.ApprovalRequest.create({
      organizationId: tenant.organizationId,
      departmentId: department._id,
      requesterMembershipId: tenant.membership._id,
      workflowExecutionId,
      workflowNodeId,
      title: values.title.trim(),
      description: values.description?.trim() || "",
      status: "pending",
      approverSteps,
      activeStepIndex: 0,
      activeApproverMembershipIds: approverSteps[0].approverMembershipIds,
      revision: 1,
      automationDepth,
    });
    await writeAction(tenant, request, "submitted");
    await notify(
      tenant,
      request,
      approverSteps[0].approverMembershipIds,
      "approval_action_required",
      "Approval required",
      `“${request.title}” is waiting for your decision.`,
    );
    return request;
  }

  async function create(tenant, values) {
    if (!hasPermission(tenant?.role, "approvals:read")) {
      throw new HttpError(403, "FORBIDDEN", "You do not have permission to submit approval requests.");
    }
    return createRequest(tenant, values);
  }

  async function createFromWorkflow(tenant, values, { executionId, nodeId } = {}) {
    if (!hasPermission(tenant?.role, "workflows:execute")
      || !validId(executionId) || typeof nodeId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(nodeId)) {
      throw new HttpError(403, "FORBIDDEN", "Workflow approval request is not authorized.");
    }
    const existing = await models.ApprovalRequest.findOne({
      organizationId: tenant.organizationId,
      workflowExecutionId: executionId,
      workflowNodeId: nodeId,
    }).lean();
    if (existing) return existing;
    const configApprover = values.approverLevels
      ? values.approverLevels.map((level) => Array.isArray(level) ? level : [level])
      : values.approvers
        ? values.approvers.map((approvers) => Array.isArray(approvers) ? approvers : [approvers])
        : [[values.approver]];
    return createRequest(tenant, {
      title: values.title,
      description: values.description,
      departmentId: values.departmentId,
      approverLevels: configApprover,
    }, { workflowExecutionId: executionId, workflowNodeId: nodeId, automationDepth: values.automationDepth || 0 });
  }

  function visibleFilter(tenant, query) {
    const scope = scopedByDepartments(tenant, "departmentId");
    const all = canManage(tenant);
    if (query.view === "submitted") {
      return { organizationId: tenant.organizationId, requesterMembershipId: tenant.membership._id, ...scope };
    }
    if (query.view === "inbox") {
      return {
        organizationId: tenant.organizationId,
        status: "pending",
        activeApproverMembershipIds: tenant.membership._id,
        ...scope,
      };
    }
    if (all) return { organizationId: tenant.organizationId, ...scope };
    return {
      organizationId: tenant.organizationId,
      ...scope,
      $or: [
        { requesterMembershipId: tenant.membership._id },
        { status: "pending", activeApproverMembershipIds: tenant.membership._id },
      ],
    };
  }

  async function list(tenant, query = {}) {
    assertReadPermission(tenant);
    const { page, limit, skip } = parsePage(query);
    const filter = visibleFilter(tenant, query);
    if (query.status && !["pending", "approved", "rejected", "changes_requested", "cancelled"].includes(query.status)) {
      throw new HttpError(400, "INVALID_APPROVAL_STATUS", "Approval status is invalid.");
    }
    if (query.status) filter.status = query.status;
    const [items, total] = await Promise.all([
      models.ApprovalRequest.find(filter)
        .populate({ path: "requesterMembershipId", select: "userId", populate: { path: "userId", select: "displayName email" } })
        .populate({ path: "departmentId", select: "name code" })
        .sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      models.ApprovalRequest.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  }

  async function get(tenant, requestId) {
    assertReadPermission(tenant);
    if (!validId(requestId)) throw new HttpError(400, "INVALID_ID", "Approval request ID is invalid.");
    const request = await models.ApprovalRequest.findOne({
      _id: requestId,
      organizationId: tenant.organizationId,
      ...scopedByDepartments(tenant, "departmentId"),
    })
      .populate({ path: "requesterMembershipId", select: "userId", populate: { path: "userId", select: "displayName email" } })
      .populate({ path: "approverSteps.approverMembershipIds", select: "userId", populate: { path: "userId", select: "displayName email" } })
      .lean();
    if (!request) throw new HttpError(404, "APPROVAL_NOT_FOUND", "Approval request not found in your authorized scope.");
    const assigned = request.approverSteps.some((step) =>
      step.approverMembershipIds.some((id) => String(id?._id || id) === String(tenant.membership._id)));
    if (!canManage(tenant) && String(request.requesterMembershipId?._id || request.requesterMembershipId) !== String(tenant.membership._id)
      && !assigned) throw new HttpError(404, "APPROVAL_NOT_FOUND", "Approval request not found in your authorized scope.");
    const actions = await models.ApprovalAction.find({
      organizationId: tenant.organizationId,
      requestId: request._id,
    }).populate({ path: "actorMembershipId", select: "userId", populate: { path: "userId", select: "displayName email" } })
      .sort({ createdAt: 1, _id: 1 }).lean();
    return { request, actions };
  }

  async function act(tenant, requestId, decision, comments) {
    if (!DECISIONS.has(decision)) throw new HttpError(400, "INVALID_APPROVAL_DECISION", "Choose approve, reject, or request changes.");
    if (typeof comments !== "string" || comments.length > 3000
      || (decision !== "approved" && !comments.trim())) {
      throw new HttpError(400, "APPROVAL_COMMENT_REQUIRED", "A reason is required when rejecting or requesting changes.");
    }
    if (!validId(requestId)) throw new HttpError(400, "INVALID_ID", "Approval request ID is invalid.");
    const request = await models.ApprovalRequest.findOne({
      _id: requestId,
      organizationId: tenant.organizationId,
      ...scopedByDepartments(tenant, "departmentId"),
    });
    if (!request) throw new HttpError(404, "APPROVAL_NOT_FOUND", "Approval request not found in your authorized scope.");
    if (!hasPermission(tenant?.role, "approvals:decide")) throw new HttpError(403, "FORBIDDEN", "You do not have permission to decide approvals.");
    if (request.status !== "pending") throw new HttpError(409, "APPROVAL_NOT_PENDING", "This approval request is no longer pending.");
    const step = request.approverSteps[request.activeStepIndex];
    if (!step || !step.approverMembershipIds.some((id) => String(id) === String(tenant.membership._id))) {
      throw new HttpError(403, "APPROVER_NOT_ASSIGNED", "Only an approver assigned to the active level can decide this request.");
    }
    const stepIndex = request.activeStepIndex;
    if (decision === "approved" && stepIndex < request.approverSteps.length - 1) {
      request.approverSteps[stepIndex].status = "approved";
      request.approverSteps[stepIndex].decidedAt = clock();
      request.activeStepIndex += 1;
      request.approverSteps[request.activeStepIndex].openedAt = clock();
      request.activeApproverMembershipIds = request.approverSteps[request.activeStepIndex].approverMembershipIds;
    } else {
      request.status = decision;
      request.approverSteps[stepIndex].decidedAt = clock();
      if (decision === "approved") request.approverSteps[stepIndex].status = "approved";
    }
    const saved = await request.save();
    await models.ApprovalAction.create({
      organizationId: tenant.organizationId,
      requestId: request._id,
      actorMembershipId: tenant.membership._id,
      action: decision,
      stepIndex,
      revision: request.revision,
      comments: comments.trim(),
    });
    const recipients = decision === "approved" && request.status === "pending"
      ? request.approverSteps[request.activeStepIndex].approverMembershipIds
      : [request.requesterMembershipId];
    await notify(
      tenant,
      request,
      recipients,
      decision === "approved" && request.status === "pending" ? "approval_action_required" : "approval_updated",
      "Approval updated",
      `“${request.title}” is now ${request.status.replaceAll("_", " ")}.`,
    );
    if (request.status === "approved" || request.status === "rejected") {
      await onEvent(tenant, `approval.${request.status}`, {
        approval: { _id: request._id, status: request.status, title: request.title },
        departmentId: request.departmentId,
        automationDepth: request.automationDepth || 0,
        eventKey: `${request._id}:${request.revision}:${request.status}`,
      });
    }
    if (request.workflowExecutionId && ["approved", "rejected"].includes(request.status)) {
      await onDecision(tenant, {
        executionId: request.workflowExecutionId,
        nodeId: request.workflowNodeId,
        requestId: request._id,
        decision: request.status,
      });
    }
    return saved;
  }

  async function resubmit(tenant, requestId, comments) {
    if (!validId(requestId)) throw new HttpError(400, "INVALID_ID", "Approval request ID is invalid.");
    if (typeof comments !== "string" || !comments.trim() || comments.length > 3000) {
      throw new HttpError(400, "RESUBMISSION_COMMENT_REQUIRED", "Add a comment describing the requested changes.");
    }
    const request = await models.ApprovalRequest.findOne({
      _id: requestId,
      organizationId: tenant.organizationId,
      requesterMembershipId: tenant.membership._id,
      status: "changes_requested",
      ...scopedByDepartments(tenant, "departmentId"),
    });
    if (!request) throw new HttpError(404, "APPROVAL_NOT_RESUBMITTABLE", "Only the requester can resubmit an approval with requested changes.");
    request.status = "pending";
    request.revision += 1;
    request.activeStepIndex = 0;
    request.activeApproverMembershipIds = request.approverSteps[0].approverMembershipIds;
    request.approverSteps = request.approverSteps.map((step, index) => ({
      approverMembershipIds: step.approverMembershipIds,
      status: "pending",
      openedAt: index === 0 ? clock() : null,
      decidedAt: null,
    }));
    await request.save();
    await models.ApprovalAction.create({
      organizationId: tenant.organizationId,
      requestId: request._id,
      actorMembershipId: tenant.membership._id,
      action: "resubmitted",
      revision: request.revision,
      comments: comments.trim(),
    });
    await notify(
      tenant, request, request.approverSteps[0].approverMembershipIds,
      "approval_action_required", "Approval resubmitted", `“${request.title}” was resubmitted for review.`,
    );
    return request;
  }

  async function cancel(tenant, requestId, comments = "") {
    if (!validId(requestId)) throw new HttpError(400, "INVALID_ID", "Approval request ID is invalid.");
    const request = await models.ApprovalRequest.findOne({
      _id: requestId,
      organizationId: tenant.organizationId,
      ...scopedByDepartments(tenant, "departmentId"),
    });
    if (!request) throw new HttpError(404, "APPROVAL_NOT_FOUND", "Approval request not found in your authorized scope.");
    const requester = String(request.requesterMembershipId) === String(tenant.membership._id);
    if ((!requester && !canManage(tenant)) || request.status !== "pending") {
      throw new HttpError(403, "APPROVAL_CANCEL_FORBIDDEN", "Only the requester or an organization approver can cancel a pending request.");
    }
    request.status = "cancelled";
    await request.save();
    await writeAction(tenant, request, "cancelled", comments.trim());
    if (request.workflowExecutionId) {
      await onDecision(tenant, {
        executionId: request.workflowExecutionId,
        nodeId: request.workflowNodeId,
        requestId: request._id,
        decision: "cancelled",
      });
    }
    return request;
  }

  return { list, get, create, createFromWorkflow, act, resubmit, cancel };
}
