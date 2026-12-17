import { Router } from "express";
import { body, validationResult } from "express-validator";
import { authenticate } from "../../middleware/authenticate.js";
import { authorize } from "../../middleware/authorize.js";
import { HttpError } from "../../middleware/errors.js";
import { tenantContext } from "../../middleware/tenantContext.js";
import { Department } from "../../models/Department.js";
import { Membership } from "../../models/Membership.js";
import { Notification } from "../../models/Notification.js";
import { Project } from "../../models/Project.js";
import { Role } from "../../models/Role.js";
import { Session } from "../../models/Session.js";
import { Task } from "../../models/Task.js";
import { TaskHistory } from "../../models/TaskHistory.js";
import { User } from "../../models/User.js";
import { Workflow } from "../../models/Workflow.js";
import { WorkflowExecution } from "../../models/WorkflowExecution.js";
import { WorkflowVersion } from "../../models/WorkflowVersion.js";
import { createWorkflowService } from "./service.js";

function validateInput(req, _res, next) {
  const result = validationResult(req);
  if (!result.isEmpty()) {
    next(new HttpError(400, "VALIDATION_FAILED", result.array({ onlyFirstError: true })[0].msg));
    return;
  }
  next();
}

const nameField = body("name").optional().isString().trim().isLength({ min: 2, max: 160 })
  .withMessage("Workflow name must be between 2 and 160 characters.");
const descriptionField = body("description").optional().isString().isLength({ max: 2000 })
  .withMessage("Workflow description cannot exceed 2000 characters.");
const departmentField = body("departmentId").optional().isMongoId().withMessage("Choose a valid workflow department.");
const graphFields = [
  body("nodes").optional().isArray({ max: 100 }).withMessage("A workflow can contain at most 100 nodes."),
  body("edges").optional().isArray({ max: 300 }).withMessage("A workflow can contain at most 300 connections."),
];

export function createWorkflowRouter({
  config,
  models = {
    Department,
    Membership,
    Notification,
    Project,
    Role,
    Session,
    Task,
    TaskHistory,
    User,
    Workflow,
    WorkflowExecution,
    WorkflowVersion,
  },
  service: workflowService,
  authenticateUser,
} = {}) {
  const router = Router();
  const service = workflowService || createWorkflowService({ models });
  const requireUser = authenticateUser || authenticate({
    secret: config.sessionSecret,
    UserModel: models.User,
    SessionModel: models.Session,
  });
  const requireTenant = tenantContext({ MembershipModel: models.Membership });

  router.get("/", requireUser, requireTenant, authorize("workflows:read"), async (req, res, next) => {
    try { res.status(200).json({ data: await service.list(req.tenant, req.query) }); } catch (error) { next(error); }
  });

  router.post("/", requireUser, requireTenant, authorize("workflows:manage"), [
    body("name").isString().trim().isLength({ min: 2, max: 160 }).withMessage("Workflow name must be between 2 and 160 characters."),
    body("departmentId").isMongoId().withMessage("Choose a valid workflow department."),
    descriptionField,
  ], validateInput, async (req, res, next) => {
    try { res.status(201).json({ data: await service.create(req.tenant, req.body) }); } catch (error) { next(error); }
  });

  router.get("/executions/:executionId", requireUser, requireTenant, authorize("workflows:read"), async (req, res, next) => {
    try { res.status(200).json({ data: { execution: await service.getExecution(req.tenant, req.params.executionId) } }); } catch (error) { next(error); }
  });

  router.post("/executions/:executionId/retry", requireUser, requireTenant, authorize("workflows:execute"), async (req, res, next) => {
    try { res.status(200).json({ data: { execution: await service.retryExecution(req.tenant, req.params.executionId) } }); } catch (error) { next(error); }
  });

  router.get("/:workflowId", requireUser, requireTenant, authorize("workflows:read"), async (req, res, next) => {
    try { res.status(200).json({ data: await service.getDetails(req.tenant, req.params.workflowId) }); } catch (error) { next(error); }
  });

  router.put("/:workflowId/draft", requireUser, requireTenant, authorize("workflows:manage"), [
    nameField,
    descriptionField,
    departmentField,
    ...graphFields,
  ], validateInput, async (req, res, next) => {
    try { res.status(200).json({ data: await service.saveDraft(req.tenant, req.params.workflowId, req.body) }); } catch (error) { next(error); }
  });

  router.post("/:workflowId/validate", requireUser, requireTenant, authorize("workflows:manage"), async (req, res, next) => {
    try { res.status(200).json({ data: { validation: await service.validate(req.tenant, req.params.workflowId) } }); } catch (error) { next(error); }
  });

  router.post("/:workflowId/publish", requireUser, requireTenant, authorize("workflows:manage"), async (req, res, next) => {
    try { res.status(200).json({ data: await service.publish(req.tenant, req.params.workflowId) }); } catch (error) { next(error); }
  });

  router.get("/:workflowId/versions", requireUser, requireTenant, authorize("workflows:read"), async (req, res, next) => {
    try { res.status(200).json({ data: await service.versions(req.tenant, req.params.workflowId, req.query) }); } catch (error) { next(error); }
  });

  router.get("/:workflowId/versions/:versionId", requireUser, requireTenant, authorize("workflows:read"), async (req, res, next) => {
    try { res.status(200).json({ data: { version: await service.version(req.tenant, req.params.workflowId, req.params.versionId) } }); } catch (error) { next(error); }
  });

  router.delete("/:workflowId", requireUser, requireTenant, authorize("workflows:manage"), async (req, res, next) => {
    try { res.status(200).json({ data: { workflow: await service.archive(req.tenant, req.params.workflowId) } }); } catch (error) { next(error); }
  });

  router.post("/:workflowId/execute", requireUser, requireTenant, authorize("workflows:execute"), [
    body().custom((value) => Object.keys(value || {}).every((key) => ["versionId", "context"].includes(key)))
      .withMessage("Only versionId and context can be provided for workflow execution."),
    body("versionId").optional({ nullable: true }).isMongoId().withMessage("Workflow version ID is invalid."),
    body("context").optional().isObject().withMessage("Workflow context must be a JSON object."),
  ], validateInput, async (req, res, next) => {
    try {
      const execution = await service.execute(req.tenant, req.params.workflowId, {
        versionId: req.body.versionId,
        context: req.body.context,
        idempotencyKey: req.get("Idempotency-Key"),
      });
      res.status(201).json({ data: { execution } });
    } catch (error) { next(error); }
  });

  router.get("/:workflowId/executions", requireUser, requireTenant, authorize("workflows:read"), async (req, res, next) => {
    try { res.status(200).json({ data: await service.executions(req.tenant, req.params.workflowId, req.query) }); } catch (error) { next(error); }
  });

  return router;
}
