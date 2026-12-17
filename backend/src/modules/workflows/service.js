import mongoose from "mongoose";
import { HttpError } from "../../middleware/errors.js";
import { effectivePermissions, hasPermission } from "../auth/permissions.js";
import { escapeRegex, pageResult, parsePage, parseSearch } from "../shared/query.js";
import { scopedByDepartments } from "../shared/tenant.js";
import { createTaskService } from "../tasks/service.js";
import {
  evaluateCondition,
  getOutgoingEdges,
  validateExecutionContext,
  validateWorkflowGraph,
} from "./validation.js";

const WORKFLOW_FIELDS = new Set(["name", "description", "departmentId", "nodes", "edges"]);
const WORKFLOW_STATUSES = new Set(["draft", "published", "archived"]);
const EXECUTION_STATUSES = new Set(["pending", "running", "completed", "failed", "cancelled"]);
const SORT_FIELDS = new Set(["name", "status", "createdAt", "updatedAt"]);
const DEFAULT_NODES = [
  { id: "start", type: "start", position: { x: 80, y: 120 }, data: { label: "Start", config: {} } },
  { id: "end", type: "end", position: { x: 360, y: 120 }, data: { label: "End", config: {} } },
];
const DEFAULT_EDGES = [
  { id: "start-end", source: "start", sourceHandle: "out", target: "end", targetHandle: "in", type: "smoothstep" },
];

function assertFields(values, allowGraph = true) {
  const keys = Object.keys(values || {});
  if (!keys.length || keys.some((key) => !WORKFLOW_FIELDS.has(key))
    || (!allowGraph && keys.some((key) => ["nodes", "edges"].includes(key)))
    || (keys.includes("nodes") !== keys.includes("edges"))) {
    throw new HttpError(400, "INVALID_WORKFLOW_FIELDS", "Provide workflow details and, when editing the graph, both nodes and connections.");
  }
}

function validId(value) {
  return mongoose.isValidObjectId(value);
}

function sessionQuery(query, session) {
  return session && typeof query.session === "function" ? query.session(session) : query;
}

function isDuplicateKey(error) {
  return error?.code === 11000;
}

export function createWorkflowService({
  models,
  taskService = createTaskService({ models }),
  approvalService = null,
  onEvent = async () => {},
  clock = () => new Date(),
}) {
  let approvalRuntime = approvalService;
  function canManage(tenant) {
    if (!hasPermission(tenant?.role, "workflows:manage")) {
      throw new HttpError(403, "FORBIDDEN", "You do not have permission to manage workflows.");
    }
  }

  function canExecute(tenant) {
    if (!hasPermission(tenant?.role, "workflows:execute")) {
      throw new HttpError(403, "FORBIDDEN", "You do not have permission to execute workflows.");
    }
  }

  function canRead(tenant) {
    if (!hasPermission(tenant?.role, "workflows:read")) {
      throw new HttpError(403, "FORBIDDEN", "You do not have permission to view workflows.");
    }
  }

  function workflowScope(tenant, includeArchived = false) {
    return {
      organizationId: tenant.organizationId,
      ...(includeArchived ? {} : { archivedAt: null }),
      ...scopedByDepartments(tenant, "departmentId"),
    };
  }

  async function findWorkflow(tenant, workflowId, { session, includeArchived = false } = {}) {
    if (!validId(workflowId)) throw new HttpError(400, "INVALID_ID", "Workflow ID is invalid.");
    const query = models.Workflow.findOne({
      _id: workflowId,
      ...workflowScope(tenant, includeArchived),
    });
    const workflow = await sessionQuery(query, session).lean();
    if (!workflow) throw new HttpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found in your authorized scope.");
    return workflow;
  }

  async function validateDepartment(tenant, departmentId) {
    if (!validId(departmentId)) throw new HttpError(400, "INVALID_WORKFLOW_DEPARTMENT", "Choose a valid workflow department.");
    const assignedDepartments = (tenant.membership?.departmentIds || []).map(String);
    if (!hasPermission(tenant?.role, "organization:manage") && !assignedDepartments.includes(String(departmentId))) {
      throw new HttpError(404, "DEPARTMENT_NOT_FOUND", "Workflow department not found in your authorized scope.");
    }
    const department = await models.Department.findOne({
      _id: departmentId,
      organizationId: tenant.organizationId,
    }).select("_id");
    if (!department) throw new HttpError(404, "DEPARTMENT_NOT_FOUND", "Workflow department not found in your authorized scope.");
  }

  async function validateNodeAssignment(tenant, workflow, assignment, permission, errors, nodeId, field) {
    if (!assignment || !["member", "role"].includes(assignment.type)) return;
    if (assignment.type === "member") {
      const membershipQuery = models.Membership.findOne({
        _id: assignment.membershipId,
        organizationId: tenant.organizationId,
        status: "active",
        departmentIds: workflow.departmentId,
      }).populate({ path: "roleId", select: "permissions builtIn name" });
      const membership = await membershipQuery;
      if (!membership || !effectivePermissions(membership.roleId).includes(permission)) {
        errors.push({
          code: membership ? "MEMBER_PERMISSION_MISSING" : "ASSIGNEE_OUT_OF_SCOPE",
          message: membership
            ? "Assigned members must have the access required for this workflow step."
            : "Assigned members must be active in the workflow department.",
          nodeId,
          field,
        });
      }
      return;
    }

    const role = await models.Role.findOne({
      _id: assignment.roleId,
      organizationId: tenant.organizationId,
    }).select("_id permissions builtIn name");
    if (!role || !effectivePermissions(role).includes(permission)) {
      errors.push({
        code: "ROLE_OUT_OF_SCOPE",
        message: "Assigned roles must belong to this organization and have the required access.",
        nodeId,
        field,
      });
      return;
    }
    const member = await models.Membership.findOne({
      organizationId: tenant.organizationId,
      roleId: role._id,
      status: "active",
      departmentIds: workflow.departmentId,
    }).select("_id");
    if (!member) {
      errors.push({
        code: "ROLE_HAS_NO_DEPARTMENT_MEMBERS",
        message: "The selected role has no active members in the workflow department.",
        nodeId,
        field,
      });
    }
  }

  async function validateGraphAndReferences(tenant, workflow, nodes, edges) {
    const result = validateWorkflowGraph(nodes, edges);
    const errors = [...result.errors];
    for (const node of Array.isArray(nodes) ? nodes : []) {
      const config = node?.data?.config;
      if (node?.type === "task" && typeof config?.projectId === "string" && validId(config.projectId)) {
        const project = await models.Project.findOne({
          _id: config.projectId,
          organizationId: tenant.organizationId,
          departmentId: workflow.departmentId,
          archivedAt: null,
          ...scopedByDepartments(tenant, "departmentId"),
        }).select("_id");
        if (!project) {
          errors.push({
            code: "TASK_PROJECT_OUT_OF_SCOPE",
            message: "Task nodes must reference an active project in the workflow department.",
            nodeId: node.id,
            field: "data.config.projectId",
          });
        }
        await validateNodeAssignment(
          tenant, workflow, config.assignment, "tasks:read", errors, node.id, "data.config.assignment",
        );
      }
      if (node?.type === "approval") {
        const approvers = config?.approverLevels || [config?.approver];
        for (const [index, approver] of approvers.entries()) {
          await validateNodeAssignment(
            tenant,
            workflow,
            approver,
            "approvals:decide",
            errors,
            node.id,
            config?.approverLevels ? `data.config.approverLevels.${index}` : "data.config.approver",
          );
        }
      }
    }
    return { valid: errors.length === 0, errors };
  }

  async function getDraft(workflow, session) {
    if (!workflow.draftVersionId) return null;
    const query = models.WorkflowVersion.findOne({
      _id: workflow.draftVersionId,
      organizationId: workflow.organizationId,
      workflowId: workflow._id,
      status: "draft",
    });
    return sessionQuery(query, session).lean();
  }

  async function getDetails(tenant, workflowId) {
    const workflow = await findWorkflow(tenant, workflowId, { includeArchived: true });
    const [draft, publishedVersion] = await Promise.all([
      getDraft(workflow),
      workflow.currentPublishedVersionId
        ? models.WorkflowVersion.findOne({
          _id: workflow.currentPublishedVersionId,
          organizationId: tenant.organizationId,
          workflowId: workflow._id,
          status: "published",
        }).lean()
        : null,
    ]);
    return { workflow, draft, publishedVersion };
  }

  async function reserveDraft(tenant, workflow, session) {
    const existing = await getDraft(workflow, session);
    if (existing) return existing;
    if (workflow.draftVersionId) {
      throw new HttpError(409, "WORKFLOW_DRAFT_UNAVAILABLE", "The current workflow draft could not be loaded. Reload and try again.");
    }

    let nodes = DEFAULT_NODES;
    let edges = DEFAULT_EDGES;
    if (workflow.currentPublishedVersionId) {
      const publishedQuery = models.WorkflowVersion.findOne({
        _id: workflow.currentPublishedVersionId,
        organizationId: tenant.organizationId,
        workflowId: workflow._id,
        status: "published",
      });
      const published = await sessionQuery(publishedQuery, session).lean();
      if (!published) throw new HttpError(409, "PUBLISHED_VERSION_UNAVAILABLE", "The current published version is unavailable.");
      nodes = published.nodes;
      edges = published.edges;
    }

    const versionId = new mongoose.Types.ObjectId();
    const reservationQuery = models.Workflow.findOneAndUpdate({
      _id: workflow._id,
      organizationId: tenant.organizationId,
      archivedAt: null,
      draftVersionId: null,
    }, {
      $inc: { versionCounter: 1 },
      $set: { draftVersionId: versionId, status: "draft", updatedByMembershipId: tenant.membership._id },
    }, { new: true });
    const reserved = await sessionQuery(reservationQuery, session).lean();
    if (!reserved) {
      const current = await findWorkflow(tenant, workflow._id, { session });
      const concurrentDraft = await getDraft(current, session);
      if (concurrentDraft) return concurrentDraft;
      throw new HttpError(409, "WORKFLOW_DRAFT_CONFLICT", "Another workflow edit is in progress. Reload and try again.");
    }

    try {
      return await models.WorkflowVersion.create({
        _id: versionId,
        organizationId: tenant.organizationId,
        workflowId: workflow._id,
        version: reserved.versionCounter,
        status: "draft",
        nodes,
        edges,
        validationStatus: "pending",
      });
    } catch (error) {
      const rollbackQuery = models.Workflow.findOneAndUpdate({
        _id: workflow._id,
        organizationId: tenant.organizationId,
        draftVersionId: versionId,
        versionCounter: reserved.versionCounter,
      }, {
        $inc: { versionCounter: -1 },
        $set: {
          draftVersionId: null,
          status: workflow.currentPublishedVersion ? "published" : "draft",
        },
      }, { new: true });
      await sessionQuery(rollbackQuery, session);
      throw error;
    }
  }

  async function list(tenant, query) {
    const { page, limit, skip } = parsePage(query);
    const filter = workflowScope(tenant, query.status === "archived");
    if (query.status) {
      if (!WORKFLOW_STATUSES.has(query.status)) throw new HttpError(400, "INVALID_WORKFLOW_STATUS", "Workflow status is invalid.");
      filter.status = query.status;
    }
    const searchTerm = parseSearch(query.search);
    if (searchTerm) {
      const search = new RegExp(escapeRegex(searchTerm), "i");
      filter.$or = [{ name: search }, { description: search }];
    }
    const sortBy = SORT_FIELDS.has(query.sortBy) ? query.sortBy : "updatedAt";
    const sortDirection = query.sortOrder === "asc" ? 1 : -1;
    const [items, total] = await Promise.all([
      models.Workflow.find(filter)
        .populate({ path: "createdByMembershipId", select: "userId", populate: { path: "userId", select: "displayName email" } })
        .populate({ path: "updatedByMembershipId", select: "userId", populate: { path: "userId", select: "displayName email" } })
        .populate({ path: "departmentId", select: "name code" })
        .sort({ [sortBy]: sortDirection, _id: -1 }).skip(skip).limit(limit).lean(),
      models.Workflow.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  }

  async function create(tenant, values) {
    canManage(tenant);
    assertFields(values, false);
    if (Object.keys(values).some((key) => !["name", "description", "departmentId"].includes(key))
      || typeof values.name !== "string" || values.name.trim().length < 2 || values.name.length > 160
      || (values.description != null && (typeof values.description !== "string" || values.description.length > 2000))) {
      throw new HttpError(400, "INVALID_WORKFLOW_FIELDS", "Provide a workflow name, optional description, and department.");
    }
    await validateDepartment(tenant, values.departmentId);
    const versionId = new mongoose.Types.ObjectId();
    const workflow = await models.Workflow.create({
      organizationId: tenant.organizationId,
      departmentId: values.departmentId,
      name: values.name.trim(),
      description: values.description?.trim() || "",
      status: "draft",
      versionCounter: 1,
      draftVersionId: versionId,
      currentPublishedVersion: null,
      currentPublishedVersionId: null,
      createdByMembershipId: tenant.membership._id,
      updatedByMembershipId: tenant.membership._id,
    });
    try {
      await models.WorkflowVersion.create({
        _id: versionId,
        organizationId: tenant.organizationId,
        workflowId: workflow._id,
        version: 1,
        status: "draft",
        nodes: DEFAULT_NODES,
        edges: DEFAULT_EDGES,
        validationStatus: "valid",
      });
    } catch (error) {
      if (models.Workflow.deleteOne) await models.Workflow.deleteOne({ _id: workflow._id, organizationId: tenant.organizationId });
      throw error;
    }
    return getDetails(tenant, workflow._id);
  }

  async function saveDraft(tenant, workflowId, values) {
    canManage(tenant);
    assertFields(values);
    const current = await findWorkflow(tenant, workflowId);
    const workflowChanges = {};
    for (const field of ["name", "description"]) {
      if (values[field] !== undefined) {
        const max = field === "name" ? 160 : 2000;
        const min = field === "name" ? 2 : 0;
        if (typeof values[field] !== "string" || values[field].trim().length < min || values[field].length > max) {
          throw new HttpError(400, "INVALID_WORKFLOW_FIELDS", `${field === "name" ? "Workflow name" : "Description"} is invalid.`);
        }
        workflowChanges[field] = values[field].trim();
      }
    }
    if (values.departmentId !== undefined) {
      await validateDepartment(tenant, values.departmentId);
      workflowChanges.departmentId = values.departmentId;
    }
    if (Object.keys(workflowChanges).length) {
      workflowChanges.updatedByMembershipId = tenant.membership._id;
      const updatedWorkflow = await models.Workflow.findOneAndUpdate({
        _id: workflowId,
        organizationId: tenant.organizationId,
        archivedAt: null,
        ...scopedByDepartments(tenant, "departmentId"),
      }, { $set: workflowChanges }, { new: true, runValidators: true }).lean();
      if (!updatedWorkflow) throw new HttpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found in your authorized scope.");
    }

    if (values.nodes === undefined) return getDetails(tenant, workflowId);
    if (!Array.isArray(values.nodes) || !Array.isArray(values.edges)) {
      throw new HttpError(400, "INVALID_WORKFLOW_GRAPH", "Workflow nodes and connections must be arrays.");
    }
    const workflow = await findWorkflow(tenant, workflowId);
    const draft = await reserveDraft(tenant, workflow);
    const validation = await validateGraphAndReferences(tenant, workflow, values.nodes, values.edges);
    const updatedDraft = await models.WorkflowVersion.findOneAndUpdate({
      _id: draft._id,
      workflowId: workflow._id,
      organizationId: tenant.organizationId,
      status: "draft",
    }, {
      $set: {
        nodes: values.nodes,
        edges: values.edges,
        validationStatus: validation.valid ? "valid" : "invalid",
        validationErrors: validation.errors,
      },
    }, { new: true, runValidators: true }).lean();
    if (!updatedDraft) throw new HttpError(409, "WORKFLOW_DRAFT_CHANGED", "The workflow draft changed while it was being saved. Reload and try again.");
    return getDetails(tenant, workflowId);
  }

  async function validate(tenant, workflowId) {
    canManage(tenant);
    const workflow = await findWorkflow(tenant, workflowId);
    const draft = await getDraft(workflow);
    if (!draft) throw new HttpError(409, "WORKFLOW_DRAFT_REQUIRED", "Save a draft before validating or publishing.");
    const result = await validateGraphAndReferences(tenant, workflow, draft.nodes, draft.edges);
    await models.WorkflowVersion.findOneAndUpdate({
      _id: draft._id,
      workflowId: workflow._id,
      organizationId: tenant.organizationId,
      status: "draft",
    }, {
      $set: {
        validationStatus: result.valid ? "valid" : "invalid",
        validationErrors: result.errors,
      },
    }, { new: true, runValidators: true });
    return result;
  }

  async function runTransaction(callback) {
    const connection = models.Workflow.db;
    if (!connection || typeof connection.startSession !== "function") return callback(null);
    const session = await connection.startSession();
    try {
      let result;
      await session.withTransaction(async () => { result = await callback(session); });
      return result;
    } finally {
      await session.endSession();
    }
  }

  async function publish(tenant, workflowId) {
    canManage(tenant);
    const workflow = await findWorkflow(tenant, workflowId);
    const draft = await getDraft(workflow);
    if (!draft) throw new HttpError(409, "WORKFLOW_DRAFT_REQUIRED", "Save a draft before publishing.");
    const validation = await validateGraphAndReferences(tenant, workflow, draft.nodes, draft.edges);
    if (!validation.valid) {
      await models.WorkflowVersion.findOneAndUpdate({
        _id: draft._id,
        workflowId: workflow._id,
        organizationId: tenant.organizationId,
        status: "draft",
      }, {
        $set: { validationStatus: "invalid", validationErrors: validation.errors },
      }, { new: true, runValidators: true });
      throw new HttpError(422, "WORKFLOW_VALIDATION_FAILED", "Resolve the workflow validation errors before publishing.", {
        errors: validation.errors,
      });
    }

    const published = await runTransaction(async (session) => {
      const versionQuery = models.WorkflowVersion.findOneAndUpdate({
        _id: draft._id,
        organizationId: tenant.organizationId,
        workflowId: workflow._id,
        status: "draft",
      }, {
        $set: {
          status: "published",
          validationStatus: "valid",
          validationErrors: [],
          publishedAt: clock(),
          publishedByMembershipId: tenant.membership._id,
        },
      }, { new: true, runValidators: true });
      const version = await sessionQuery(versionQuery, session).lean();
      if (!version) throw new HttpError(409, "WORKFLOW_VERSION_CHANGED", "This workflow version is no longer a draft.");
      const workflowQuery = models.Workflow.findOneAndUpdate({
        _id: workflow._id,
        organizationId: tenant.organizationId,
        archivedAt: null,
        draftVersionId: draft._id,
        ...scopedByDepartments(tenant, "departmentId"),
      }, {
        $set: {
          draftVersionId: null,
          currentPublishedVersion: version.version,
          currentPublishedVersionId: version._id,
          status: "published",
          updatedByMembershipId: tenant.membership._id,
        },
      }, { new: true, runValidators: true });
      const updatedWorkflow = await sessionQuery(workflowQuery, session).lean();
      if (!updatedWorkflow) throw new HttpError(409, "WORKFLOW_PUBLISH_CONFLICT", "The workflow changed while it was being published. Reload and try again.");
      return version;
    });
    return { version: published, workflow: await getDetails(tenant, workflowId) };
  }

  async function versions(tenant, workflowId, query) {
    const workflow = await findWorkflow(tenant, workflowId, { includeArchived: true });
    const { page, limit, skip } = parsePage(query);
    const filter = { organizationId: tenant.organizationId, workflowId: workflow._id };
    const [items, total] = await Promise.all([
      models.WorkflowVersion.find(filter).sort({ version: -1 }).skip(skip).limit(limit).lean(),
      models.WorkflowVersion.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  }

  async function version(tenant, workflowId, versionId) {
    const workflow = await findWorkflow(tenant, workflowId, { includeArchived: true });
    if (!validId(versionId)) throw new HttpError(400, "INVALID_ID", "Workflow version ID is invalid.");
    const item = await models.WorkflowVersion.findOne({
      _id: versionId,
      organizationId: tenant.organizationId,
      workflowId: workflow._id,
    }).lean();
    if (!item) throw new HttpError(404, "WORKFLOW_VERSION_NOT_FOUND", "Workflow version not found.");
    return item;
  }

  async function archive(tenant, workflowId) {
    canManage(tenant);
    const workflow = await findWorkflow(tenant, workflowId);
    const activeExecutions = await models.WorkflowExecution.countDocuments({
      organizationId: tenant.organizationId,
      workflowId: workflow._id,
      executionStatus: { $in: ["pending", "running"] },
    });
    if (activeExecutions) throw new HttpError(409, "WORKFLOW_HAS_ACTIVE_EXECUTIONS", "Wait for pending and running executions before archiving this workflow.");
    const archived = await models.Workflow.findOneAndUpdate({
      _id: workflow._id,
      organizationId: tenant.organizationId,
      archivedAt: null,
      ...scopedByDepartments(tenant, "departmentId"),
    }, {
      $set: { status: "archived", archivedAt: clock(), updatedByMembershipId: tenant.membership._id },
    }, { new: true, runValidators: true }).lean();
    if (!archived) throw new HttpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found in your authorized scope.");
    return archived;
  }

  async function lookupIdempotentExecution(tenant, workflow, version, idempotencyKey) {
    const existing = await models.WorkflowExecution.findOne({
      organizationId: tenant.organizationId,
      triggeredByMembershipId: tenant.membership._id,
      idempotencyKey,
    }).lean();
    if (existing && (String(existing.workflowId) !== String(workflow._id)
      || String(existing.workflowVersionId) !== String(version._id))) {
      throw new HttpError(409, "IDEMPOTENCY_KEY_REUSED", "This idempotency key was already used for a different workflow version.");
    }
    return existing;
  }

  async function execute(tenant, workflowId, { versionId, context, idempotencyKey, automationDepth = 0 }) {
    canExecute(tenant);
    const workflow = await findWorkflow(tenant, workflowId);
    if (workflow.status === "archived") throw new HttpError(409, "WORKFLOW_ARCHIVED", "Archived workflows cannot be executed.");
    if (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)) {
      throw new HttpError(400, "INVALID_IDEMPOTENCY_KEY", "Provide an 8 to 128 character idempotency key.");
    }
    let safeContext;
    try {
      safeContext = validateExecutionContext(context);
    } catch (error) {
      throw new HttpError(400, "INVALID_WORKFLOW_CONTEXT", error.message);
    }
    if (![0, 1].includes(automationDepth)) {
      throw new HttpError(400, "INVALID_AUTOMATION_DEPTH", "Workflow automation depth is invalid.");
    }
    const selectedVersionId = versionId || workflow.currentPublishedVersionId;
    if (!selectedVersionId || !validId(selectedVersionId)) {
      throw new HttpError(409, "PUBLISHED_WORKFLOW_REQUIRED", "Publish a workflow version before executing it.");
    }
    const selectedVersion = await models.WorkflowVersion.findOne({
      _id: selectedVersionId,
      organizationId: tenant.organizationId,
      workflowId: workflow._id,
      status: "published",
    }).lean();
    if (!selectedVersion) throw new HttpError(404, "PUBLISHED_VERSION_NOT_FOUND", "Select a published version of this workflow.");
    const validation = await validateGraphAndReferences(tenant, workflow, selectedVersion.nodes, selectedVersion.edges);
    if (!validation.valid) {
      throw new HttpError(409, "PUBLISHED_WORKFLOW_INVALID", "This workflow version can no longer be executed safely.", {
        errors: validation.errors,
      });
    }

    const existing = await lookupIdempotentExecution(tenant, workflow, selectedVersion, idempotencyKey);
    if (existing) {
      if (existing.executionStatus === "pending") return runExecution(tenant, existing._id);
      return existing;
    }
    let execution;
    try {
      execution = await models.WorkflowExecution.create({
        organizationId: tenant.organizationId,
        workflowId: workflow._id,
        workflowVersionId: selectedVersion._id,
        executionStatus: "pending",
        currentNodeId: null,
        triggeredByMembershipId: tenant.membership._id,
        idempotencyKey,
        context: safeContext,
        automationDepth,
        nodeExecutionHistory: [],
        errorDetails: {},
      });
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      const duplicate = await lookupIdempotentExecution(tenant, workflow, selectedVersion, idempotencyKey);
      if (!duplicate) throw error;
      if (duplicate.executionStatus === "pending") return runExecution(tenant, duplicate._id);
      return duplicate;
    }
    return runExecution(tenant, execution._id);
  }

  async function saveExecution(executionId, organizationId, values) {
    const updated = await models.WorkflowExecution.findOneAndUpdate({
      _id: executionId,
      organizationId,
      executionStatus: "running",
    }, { $set: values }, { new: true, runValidators: true }).lean();
    if (!updated) throw new HttpError(409, "EXECUTION_STATE_CHANGED", "Workflow execution state changed unexpectedly.");
    return updated;
  }

  async function failExecution(tenant, execution, history, nodeId, error) {
    const knownHttpError = error instanceof HttpError;
    const code = knownHttpError ? error.code : "NODE_EXECUTION_FAILED";
    const message = knownHttpError ? error.message : "The workflow step failed. Contact an administrator.";
    const retryable = !knownHttpError || error.status >= 500;
    const item = [...history].reverse().find((entry) => entry.nodeId === nodeId);
    if (item) {
      item.status = "failed";
      item.completedAt = clock();
      item.error = { code, message };
    }
    const updated = await models.WorkflowExecution.findOneAndUpdate({
      _id: execution._id,
      organizationId: tenant.organizationId,
      executionStatus: "running",
    }, {
      $set: {
        executionStatus: "failed",
        currentNodeId: nodeId || null,
        nodeExecutionHistory: history,
        errorDetails: { nodeId: nodeId || null, code, message, retryable },
        completedAt: clock(),
      },
    }, { new: true, runValidators: true }).lean();
    if (!updated) throw new HttpError(409, "EXECUTION_STATE_CHANGED", "Workflow execution state changed unexpectedly.");
    return updated;
  }

  async function retryExecution(tenant, executionId) {
    canExecute(tenant);
    if (!validId(executionId)) throw new HttpError(400, "INVALID_ID", "Execution ID is invalid.");
    const execution = await models.WorkflowExecution.findOne({
      _id: executionId,
      organizationId: tenant.organizationId,
    }).lean();
    if (!execution) throw new HttpError(404, "EXECUTION_NOT_FOUND", "Workflow execution not found.");
    const workflow = await findWorkflow(tenant, execution.workflowId);
    if (execution.executionStatus !== "failed" || !execution.errorDetails?.retryable) {
      throw new HttpError(409, "EXECUTION_NOT_RETRYABLE", "This workflow execution cannot be retried safely.");
    }
    const pending = await models.WorkflowExecution.findOneAndUpdate({
      _id: execution._id,
      organizationId: tenant.organizationId,
      workflowId: workflow._id,
      executionStatus: "failed",
      "errorDetails.retryable": true,
    }, {
      $set: {
        executionStatus: "pending",
        completedAt: null,
        errorDetails: { nodeId: null, code: null, message: null, retryable: false },
      },
    }, { new: true }).lean();
    if (!pending) throw new HttpError(409, "EXECUTION_RETRY_CONFLICT", "This execution changed before it could be retried.");
    return runExecution(tenant, pending._id);
  }

  async function runExecution(tenant, executionId) {
    canExecute(tenant);
    const executionFilter = { _id: executionId, organizationId: tenant.organizationId };
    let execution = await models.WorkflowExecution.findOne(executionFilter).lean();
    if (!execution) throw new HttpError(404, "EXECUTION_NOT_FOUND", "Workflow execution not found.");
    const workflow = await findWorkflow(tenant, execution.workflowId);
    if (execution.executionStatus !== "pending") return execution;
    execution = await models.WorkflowExecution.findOneAndUpdate({
      ...executionFilter,
      executionStatus: "pending",
    }, {
      $set: { executionStatus: "running", startedAt: execution.startedAt || clock() },
    }, { new: true }).lean();
    if (!execution) return models.WorkflowExecution.findOne(executionFilter).lean();

    const version = await models.WorkflowVersion.findOne({
      _id: execution.workflowVersionId,
      workflowId: workflow._id,
      organizationId: tenant.organizationId,
      status: "published",
    }).lean();
    if (!version) {
      return failExecution(tenant, execution, execution.nodeExecutionHistory || [], null,
        new HttpError(409, "PUBLISHED_VERSION_NOT_FOUND", "The published workflow version is unavailable."));
    }
    const validation = await validateGraphAndReferences(tenant, workflow, version.nodes, version.edges);
    if (!validation.valid) {
      return failExecution(tenant, execution, execution.nodeExecutionHistory || [], null,
        new HttpError(409, "PUBLISHED_WORKFLOW_INVALID", "The published workflow is no longer valid."));
    }

    const nodes = new Map(version.nodes.map((node) => [node.id, node]));
    const history = execution.nodeExecutionHistory || [];
    const start = version.nodes.find((node) => node.type === "start");
    let currentNodeId = execution.currentNodeId || start?.id;
    let processed = 0;
    while (currentNodeId) {
      if (processed >= 100) {
        return failExecution(tenant, execution, history, currentNodeId,
          new HttpError(422, "WORKFLOW_STEP_LIMIT", "Workflow execution exceeded the maximum node count."));
      }
      const node = nodes.get(currentNodeId);
      if (!node) {
        return failExecution(tenant, execution, history, currentNodeId,
          new HttpError(409, "WORKFLOW_NODE_MISSING", "The current workflow node is unavailable."));
      }
      processed += 1;
      const now = clock();
      let entry = [...history].reverse().find((item) => item.nodeId === node.id);
      if (entry?.status === "failed" || entry?.status === "completed") entry = null;
      if (!entry) {
        const attempt = history.filter((item) => item.nodeId === node.id).length + 1;
        entry = {
          nodeId: node.id,
          nodeType: node.type,
          attempt,
          status: "running",
          startedAt: now,
          completedAt: null,
          result: null,
          error: { code: null, message: null },
        };
        history.push(entry);
      } else {
        entry.status = "running";
        entry.startedAt ||= now;
        entry.completedAt = null;
        entry.error = { code: null, message: null };
      }
      try {
        await saveExecution(execution._id, tenant.organizationId, {
          currentNodeId: node.id,
          nodeExecutionHistory: history,
        });
        let result = {};
        if (node.type === "task") {
          const config = node.data.config;
          const taskValues = {
            projectId: config.projectId,
            title: config.title.trim(),
            description: config.description?.trim() || "",
            priority: config.priority || "medium",
            dueDate: config.dueDate || null,
            assignedToMembershipId: config.assignment.type === "member" ? config.assignment.membershipId : null,
            assignedRoleId: config.assignment.type === "role" ? config.assignment.roleId : null,
          };
          const task = await taskService.createFromWorkflow(tenant, taskValues, {
            executionId: execution._id,
            nodeId: node.id,
            automationDepth: execution.automationDepth || 0,
          });
          result = { taskId: String(task._id) };
        } else if (node.type === "approval") {
          if (!approvalRuntime) {
            throw new HttpError(503, "APPROVAL_SERVICE_UNAVAILABLE", "Workflow approval service is unavailable.");
          }
          const approval = await approvalRuntime.createFromWorkflow(tenant, {
            ...node.data.config,
            departmentId: workflow.departmentId,
            automationDepth: execution.automationDepth || 0,
          }, { executionId: execution._id, nodeId: node.id });
          entry.status = "pending";
          entry.result = { approvalRequestId: String(approval._id) };
          await saveExecution(execution._id, tenant.organizationId, {
            executionStatus: "running",
            currentNodeId: node.id,
            nodeExecutionHistory: history,
          });
          return models.WorkflowExecution.findOne(executionFilter).lean();
        } else if (node.type === "condition") {
          let matched;
          try {
            matched = evaluateCondition(node.data.config, execution.context || {});
          } catch (error) {
            throw new HttpError(422, "WORKFLOW_CONDITION_INVALID", error.message);
          }
          result = { matched };
        }
        entry.status = "completed";
        entry.completedAt = clock();
        entry.result = result;
        if (node.type === "end") {
          await saveExecution(execution._id, tenant.organizationId, {
            executionStatus: "completed",
            currentNodeId: null,
            nodeExecutionHistory: history,
            completedAt: clock(),
            errorDetails: { nodeId: null, code: null, message: null, retryable: false },
          });
          await onEvent(tenant, "workflow.completed", {
            workflow: { _id: workflow._id },
            execution: { _id: execution._id, executionStatus: "completed" },
            departmentId: workflow.departmentId,
            automationDepth: execution.automationDepth || 0,
            eventKey: `${execution._id}:completed`,
          });
          return models.WorkflowExecution.findOne(executionFilter).lean();
        }
        const outEdges = getOutgoingEdges(version.edges, node.id);
        const nextEdge = node.type === "condition"
          ? outEdges.find((edge) => edge.sourceHandle === (result.matched ? "true" : "false"))
          : outEdges[0];
        if (!nextEdge) throw new HttpError(409, "WORKFLOW_PATH_MISSING", "The workflow has no valid next step.");
        currentNodeId = nextEdge.target;
        await saveExecution(execution._id, tenant.organizationId, {
          currentNodeId,
          nodeExecutionHistory: history,
        });
      } catch (error) {
        return failExecution(tenant, execution, history, node.id, error);
      }
    }
    return failExecution(tenant, execution, history, currentNodeId, new HttpError(409, "WORKFLOW_PATH_MISSING", "The workflow ended without an End node."));
  }

  async function executions(tenant, workflowId, query) {
    const workflow = await findWorkflow(tenant, workflowId, { includeArchived: true });
    const { page, limit, skip } = parsePage(query);
    const filter = { organizationId: tenant.organizationId, workflowId: workflow._id };
    if (query.status) {
      if (!EXECUTION_STATUSES.has(query.status)) throw new HttpError(400, "INVALID_EXECUTION_STATUS", "Execution status is invalid.");
      filter.executionStatus = query.status;
    }
    const [items, total] = await Promise.all([
      models.WorkflowExecution.find(filter)
        .populate({ path: "workflowVersionId", select: "version" })
        .populate({ path: "triggeredByMembershipId", select: "userId", populate: { path: "userId", select: "displayName email" } })
        .sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      models.WorkflowExecution.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  }

  async function getExecution(tenant, executionId) {
    canRead(tenant);
    if (!validId(executionId)) throw new HttpError(400, "INVALID_ID", "Execution ID is invalid.");
    const execution = await models.WorkflowExecution.findOne({
      _id: executionId,
      organizationId: tenant.organizationId,
    })
      .populate({ path: "workflowVersionId", select: "version" })
      .populate({ path: "triggeredByMembershipId", select: "userId", populate: { path: "userId", select: "displayName email" } })
      .lean();
    if (!execution) throw new HttpError(404, "EXECUTION_NOT_FOUND", "Workflow execution not found.");
    await findWorkflow(tenant, execution.workflowId, { includeArchived: true });
    return execution;
  }

  return {
    list,
    create,
    getDetails,
    saveDraft,
    validate,
    publish,
    versions,
    version,
    archive,
    execute,
    executions,
    getExecution,
    retryExecution,
    setApprovalService(service) {
      approvalRuntime = service;
    },
    async resumeAfterApproval(tenant, { executionId, nodeId, requestId, decision }) {
      if (!validId(executionId) || typeof nodeId !== "string" || !validId(requestId)) {
        throw new HttpError(400, "INVALID_APPROVAL_EXECUTION_REFERENCE", "Approval workflow reference is invalid.");
      }
      const execution = await models.WorkflowExecution.findOne({
        _id: executionId,
        organizationId: tenant.organizationId,
        executionStatus: "running",
        currentNodeId: nodeId,
      }).lean();
      if (!execution) throw new HttpError(409, "APPROVAL_EXECUTION_NOT_WAITING", "Workflow execution is not waiting at this approval node.");
      const history = execution.nodeExecutionHistory || [];
      const entry = [...history].reverse().find((item) => item.nodeId === nodeId && item.status === "pending");
      if (!entry || String(entry.result?.approvalRequestId) !== String(requestId)) {
        throw new HttpError(409, "APPROVAL_EXECUTION_MISMATCH", "Approval request does not match the waiting workflow node.");
      }
      if (decision !== "approved") {
        entry.status = "failed";
        entry.completedAt = clock();
        entry.error = {
          code: decision === "cancelled" ? "APPROVAL_CANCELLED" : "APPROVAL_REJECTED",
          message: decision === "cancelled" ? "Approval was cancelled." : "Approval was rejected.",
        };
        return models.WorkflowExecution.findOneAndUpdate({
          _id: execution._id,
          organizationId: tenant.organizationId,
          executionStatus: "running",
          currentNodeId: nodeId,
        }, {
          $set: {
            executionStatus: "failed",
            nodeExecutionHistory: history,
            errorDetails: {
              nodeId,
              code: entry.error.code,
              message: entry.error.message,
              retryable: false,
            },
            completedAt: clock(),
          },
        }, { new: true, runValidators: true }).lean();
      }
      const workflow = await findWorkflow(tenant, execution.workflowId);
      const version = await models.WorkflowVersion.findOne({
        _id: execution.workflowVersionId,
        organizationId: tenant.organizationId,
        workflowId: workflow._id,
        status: "published",
      }).lean();
      const node = version?.nodes.find((item) => item.id === nodeId);
      const next = node && getOutgoingEdges(version.edges, node.id)[0];
      if (!next) throw new HttpError(409, "APPROVAL_PATH_MISSING", "The approved workflow node has no valid next step.");
      entry.status = "completed";
      entry.completedAt = clock();
      entry.result = { ...entry.result, decision: "approved" };
      const pending = await models.WorkflowExecution.findOneAndUpdate({
        _id: execution._id,
        organizationId: tenant.organizationId,
        executionStatus: "running",
        currentNodeId: nodeId,
      }, {
        $set: {
          executionStatus: "pending",
          currentNodeId: next.target,
          nodeExecutionHistory: history,
        },
      }, { new: true, runValidators: true }).lean();
      if (!pending) throw new HttpError(409, "APPROVAL_EXECUTION_CHANGED", "Workflow execution changed before it could resume.");
      return runExecution(tenant, pending._id);
    },
  };
}
