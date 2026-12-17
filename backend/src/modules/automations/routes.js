import { Router } from "express";
import { body, validationResult } from "express-validator";
import { authenticate } from "../../middleware/authenticate.js";
import { authorize } from "../../middleware/authorize.js";
import { HttpError } from "../../middleware/errors.js";
import { tenantContext } from "../../middleware/tenantContext.js";
import { AutomationLog } from "../../models/AutomationLog.js";
import { AutomationRule } from "../../models/AutomationRule.js";
import { Department } from "../../models/Department.js";
import { Membership } from "../../models/Membership.js";
import { Notification } from "../../models/Notification.js";
import { Project } from "../../models/Project.js";
import { Session } from "../../models/Session.js";
import { User } from "../../models/User.js";
import { Workflow } from "../../models/Workflow.js";
import { createAutomationService } from "./service.js";

function validateInput(req, _res, next) {
  const result = validationResult(req);
  if (!result.isEmpty()) {
    next(new HttpError(400, "VALIDATION_FAILED", result.array({ onlyFirstError: true })[0].msg));
    return;
  }
  next();
}

export function createAutomationRouter({
  config,
  models = { AutomationLog, AutomationRule, Department, Membership, Notification, Project, Session, User, Workflow },
  service,
  authenticateUser,
} = {}) {
  const router = Router();
  const automationService = service || createAutomationService({ models });
  const requireUser = authenticateUser || authenticate({
    secret: config.sessionSecret,
    UserModel: models.User,
    SessionModel: models.Session,
  });
  const requireTenant = tenantContext({ MembershipModel: models.Membership });
  const ruleValidation = [
    body().isObject().withMessage("Automation rule must be a JSON object."),
    body("name").isString().trim().isLength({ min: 2, max: 160 }).withMessage("Rule name must be between 2 and 160 characters."),
    body("description").optional().isString().isLength({ max: 2000 }).withMessage("Rule description cannot exceed 2000 characters."),
    body("departmentId").isMongoId().withMessage("Choose a valid department."),
    body("triggerEvent").isIn(["task.created", "task.completed", "task.overdue", "approval.approved", "approval.rejected", "workflow.completed"])
      .withMessage("Automation trigger is unsupported."),
    body("conditions").isArray({ max: 10 }).withMessage("A rule can have at most ten conditions."),
    body("actions").isArray({ min: 1, max: 5 }).withMessage("A rule needs one to five actions."),
    body("enabled").optional().isBoolean().withMessage("Enabled state must be true or false."),
  ];

  router.get("/", requireUser, requireTenant, authorize("automations:manage"), async (req, res, next) => {
    try { res.status(200).json({ data: await automationService.list(req.tenant, req.query) }); } catch (error) { next(error); }
  });

  router.post("/", requireUser, requireTenant, authorize("automations:manage"), ruleValidation, validateInput, async (req, res, next) => {
    try { res.status(201).json({ data: { rule: await automationService.create(req.tenant, req.body) } }); } catch (error) { next(error); }
  });

  router.post("/overdue/dispatch", requireUser, requireTenant, authorize("automations:manage"), async (req, res, next) => {
    try { res.status(200).json({ data: await automationService.dispatchOverdue(req.tenant) }); } catch (error) { next(error); }
  });

  router.put("/:ruleId", requireUser, requireTenant, authorize("automations:manage"), ruleValidation, validateInput, async (req, res, next) => {
    try {
      const rule = await automationService.update(req.tenant, req.params.ruleId, req.body);
      res.status(200).json({ data: { rule } });
    } catch (error) { next(error); }
  });

  router.patch("/:ruleId/enabled", requireUser, requireTenant, authorize("automations:manage"), [
    body().custom((value) => Object.keys(value || {}).length === 1 && typeof value.enabled === "boolean")
      .withMessage("Provide only an enabled boolean."),
  ], validateInput, async (req, res, next) => {
    try {
      const rule = await automationService.setEnabled(req.tenant, req.params.ruleId, req.body.enabled);
      res.status(200).json({ data: { rule } });
    } catch (error) { next(error); }
  });

  router.get("/:ruleId/logs", requireUser, requireTenant, authorize("automations:manage"), async (req, res, next) => {
    try { res.status(200).json({ data: await automationService.logs(req.tenant, req.params.ruleId, req.query) }); } catch (error) { next(error); }
  });

  router.post("/logs/:logId/retry", requireUser, requireTenant, authorize("automations:manage"), async (req, res, next) => {
    try {
      const log = await automationService.retry(req.tenant, req.params.logId);
      res.status(200).json({ data: { log } });
    } catch (error) { next(error); }
  });

  return router;
}
