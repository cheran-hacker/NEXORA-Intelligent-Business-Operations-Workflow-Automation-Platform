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
import { createTaskService } from "./service.js";

function validateInput(req, _res, next) {
  const result = validationResult(req);
  if (!result.isEmpty()) {
    next(new HttpError(400, "VALIDATION_FAILED", result.array({ onlyFirstError: true })[0].msg));
    return;
  }
  next();
}

const taskOptionalFields = [
  body("description").optional().isString().isLength({ max: 3000 }).withMessage("Task description cannot exceed 3000 characters."),
  body("status").optional().isIn(["todo", "in_progress", "blocked", "done"]).withMessage("Task status is invalid."),
  body("priority").optional().isIn(["low", "medium", "high", "urgent"]).withMessage("Task priority is invalid."),
  body("dueDate").optional({ nullable: true }).isISO8601().withMessage("Task due date must be a valid date."),
  body("assignedToMembershipId").optional({ nullable: true }).isMongoId().withMessage("Assignee membership ID is invalid."),
  body("dependsOnTaskIds").optional().isArray({ max: 25 }).withMessage("A task can depend on at most 25 tasks."),
  body("dependsOnTaskIds.*").optional().isMongoId().withMessage("Dependency task ID is invalid."),
];
const taskUpdateFields = [
  body("title").optional().isString().trim().isLength({ min: 2, max: 180 }).withMessage("Task title must be between 2 and 180 characters."),
  ...taskOptionalFields,
];

export function createTaskRouter({
  config,
  models = { Department, Membership, Notification, Project, Role, Session, Task, TaskHistory, User },
  service: taskService,
  authenticateUser,
} = {}) {
  const router = Router();
  const service = taskService || createTaskService({ models });
  const requireUser = authenticateUser || authenticate({
    secret: config.sessionSecret,
    UserModel: models.User,
    SessionModel: models.Session,
  });
  const requireTenant = tenantContext({ MembershipModel: models.Membership });

  router.get("/", requireUser, requireTenant, authorize("tasks:read"), async (req, res, next) => {
    try { res.status(200).json({ data: await service.list(req.tenant, req.query) }); } catch (error) { next(error); }
  });

  router.post("/", requireUser, requireTenant, authorize("tasks:manage"), [
    body("projectId").isMongoId().withMessage("Choose a valid project."),
    body("title").isString().trim().isLength({ min: 2, max: 180 }).withMessage("Task title must be between 2 and 180 characters."),
    ...taskOptionalFields,
  ], validateInput, async (req, res, next) => {
    try { res.status(201).json({ data: { task: await service.create(req.tenant, req.body) } }); } catch (error) { next(error); }
  });

  router.get("/:taskId", requireUser, requireTenant, authorize("tasks:read"), async (req, res, next) => {
    try { res.status(200).json({ data: await service.get(req.tenant, req.params.taskId, req.query) }); } catch (error) { next(error); }
  });

  router.patch("/:taskId", requireUser, requireTenant, authorize("tasks:manage"), taskUpdateFields, validateInput, async (req, res, next) => {
    try { res.status(200).json({ data: { task: await service.update(req.tenant, req.params.taskId, req.body) } }); } catch (error) { next(error); }
  });

  router.delete("/:taskId", requireUser, requireTenant, authorize("tasks:manage"), async (req, res, next) => {
    try { res.status(200).json({ data: { task: await service.archive(req.tenant, req.params.taskId) } }); } catch (error) { next(error); }
  });

  return router;
}

