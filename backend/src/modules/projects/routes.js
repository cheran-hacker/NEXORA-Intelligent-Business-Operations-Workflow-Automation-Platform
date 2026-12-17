import { Router } from "express";
import { body, validationResult } from "express-validator";
import { authenticate } from "../../middleware/authenticate.js";
import { authorize } from "../../middleware/authorize.js";
import { HttpError } from "../../middleware/errors.js";
import { tenantContext } from "../../middleware/tenantContext.js";
import { Department } from "../../models/Department.js";
import { Membership } from "../../models/Membership.js";
import { Project } from "../../models/Project.js";
import { Session } from "../../models/Session.js";
import { Task } from "../../models/Task.js";
import { User } from "../../models/User.js";
import { createProjectService } from "./service.js";

function validateInput(req, _res, next) {
  const result = validationResult(req);
  if (!result.isEmpty()) {
    next(new HttpError(400, "VALIDATION_FAILED", result.array({ onlyFirstError: true })[0].msg));
    return;
  }
  next();
}

const projectOptionalFields = [
  body("description").optional().isString().isLength({ max: 2000 }).withMessage("Project description cannot exceed 2000 characters."),
  body("status").optional().isIn(["planned", "in_progress", "on_hold", "completed"]).withMessage("Project status is invalid."),
  body("startDate").optional({ nullable: true }).isISO8601().withMessage("Project start date must be a valid date."),
  body("dueDate").optional({ nullable: true }).isISO8601().withMessage("Project due date must be a valid date."),
];
const projectFields = [
  body("name").optional().isString().trim().isLength({ min: 2, max: 160 }).withMessage("Project name must be between 2 and 160 characters."),
  body("departmentId").optional().isMongoId().withMessage("Choose a valid department."),
  ...projectOptionalFields,
];

export function createProjectRouter({
  config,
  models = { Department, Membership, Project, Session, Task, User },
  authenticateUser,
} = {}) {
  const router = Router();
  const service = createProjectService({ models });
  const requireUser = authenticateUser || authenticate({
    secret: config.sessionSecret,
    UserModel: models.User,
    SessionModel: models.Session,
  });
  const requireTenant = tenantContext({ MembershipModel: models.Membership });

  router.get("/", requireUser, requireTenant, authorize("projects:read"), async (req, res, next) => {
    try { res.status(200).json({ data: await service.list(req.tenant, req.query) }); } catch (error) { next(error); }
  });

  router.post("/", requireUser, requireTenant, authorize("projects:manage"), [
    body("name").isString().trim().isLength({ min: 2, max: 160 }).withMessage("Project name must be between 2 and 160 characters."),
    body("departmentId").isMongoId().withMessage("Choose a valid department."),
    ...projectOptionalFields,
  ], validateInput, async (req, res, next) => {
    try {
      res.status(201).json({ data: { project: await service.create(req.tenant, req.body) } });
    } catch (error) { next(error); }
  });

  router.get("/:projectId", requireUser, requireTenant, authorize("projects:read"), async (req, res, next) => {
    try { res.status(200).json({ data: { project: await service.get(req.tenant, req.params.projectId) } }); } catch (error) { next(error); }
  });

  router.patch("/:projectId", requireUser, requireTenant, authorize("projects:manage"), projectFields, validateInput, async (req, res, next) => {
    try { res.status(200).json({ data: { project: await service.update(req.tenant, req.params.projectId, req.body) } }); } catch (error) { next(error); }
  });

  router.delete("/:projectId", requireUser, requireTenant, authorize("projects:manage"), async (req, res, next) => {
    try { res.status(200).json({ data: { project: await service.archive(req.tenant, req.params.projectId) } }); } catch (error) { next(error); }
  });

  return router;
}

