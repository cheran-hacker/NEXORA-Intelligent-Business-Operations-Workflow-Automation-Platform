import { Router } from "express";
import { body, validationResult } from "express-validator";
import { authenticate } from "../../middleware/authenticate.js";
import { authorize } from "../../middleware/authorize.js";
import { HttpError } from "../../middleware/errors.js";
import { tenantContext } from "../../middleware/tenantContext.js";
import { Department } from "../../models/Department.js";
import { Invitation } from "../../models/Invitation.js";
import { Membership } from "../../models/Membership.js";
import { Session } from "../../models/Session.js";
import { User } from "../../models/User.js";
import { createDepartmentService } from "./service.js";

function validateInput(req, _res, next) {
  const result = validationResult(req);
  if (!result.isEmpty()) {
    next(new HttpError(400, "VALIDATION_FAILED", result.array({ onlyFirstError: true })[0].msg));
    return;
  }
  next();
}

export function createDepartmentRouter({ config, models = { Department, Invitation, Membership, Session, User }, authenticateUser } = {}) {
  const router = Router();
  const service = createDepartmentService({ models });
  const requireUser = authenticateUser || authenticate({
    secret: config.sessionSecret,
    UserModel: models.User,
    SessionModel: models.Session,
  });
  const requireTenant = tenantContext({ MembershipModel: models.Membership });

  router.get("/", requireUser, requireTenant, authorize("departments:read"), async (req, res, next) => {
    try {
      const result = await service.list(req.tenant, req.query);
      res.status(200).json({ data: result });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", requireUser, requireTenant, authorize("departments:create"), [
    body("name").isString().trim().isLength({ min: 2, max: 120 }).withMessage("Department name must be between 2 and 120 characters."),
    body("code").isString().trim().matches(/^[A-Za-z0-9][A-Za-z0-9_-]{1,19}$/).withMessage("Department code must be 2–20 letters, numbers, underscores, or hyphens."),
    body("description").optional().isString().isLength({ max: 500 }).withMessage("Description cannot exceed 500 characters."),
    body("parentDepartmentId").optional({ nullable: true }).isMongoId().withMessage("Parent department ID is invalid."),
    body("managerMembershipId").optional({ nullable: true }).isMongoId().withMessage("Manager membership ID is invalid."),
  ], validateInput, async (req, res, next) => {
    try {
      if (Object.keys(req.body).some((key) => !["name", "code", "description", "parentDepartmentId", "managerMembershipId"].includes(key))) {
        throw new HttpError(400, "UNKNOWN_FIELDS", "The request contains unsupported department fields.");
      }
      const department = await service.create(req.tenant, req.body);
      res.status(201).json({ data: { department } });
    } catch (error) {
      next(error.code === 11000
        ? new HttpError(409, "DEPARTMENT_CODE_EXISTS", "A department with this code already exists.")
        : error);
    }
  });

  router.patch("/:departmentId", requireUser, requireTenant, authorize("departments:manage"), [
    body("name").optional().isString().trim().isLength({ min: 2, max: 120 }).withMessage("Department name must be between 2 and 120 characters."),
    body("code").optional().isString().trim().matches(/^[A-Za-z0-9][A-Za-z0-9_-]{1,19}$/).withMessage("Department code is invalid."),
    body("description").optional().isString().isLength({ max: 500 }).withMessage("Description cannot exceed 500 characters."),
    body("parentDepartmentId").optional({ nullable: true }).isMongoId().withMessage("Parent department ID is invalid."),
    body("managerMembershipId").optional({ nullable: true }).isMongoId().withMessage("Manager membership ID is invalid."),
  ], validateInput, async (req, res, next) => {
    try {
      const department = await service.update(req.tenant, req.params.departmentId, req.body);
      res.status(200).json({ data: { department } });
    } catch (error) {
      next(error.code === 11000
        ? new HttpError(409, "DEPARTMENT_CODE_EXISTS", "A department with this code already exists.")
        : error);
    }
  });

  router.delete("/:departmentId", requireUser, requireTenant, authorize("departments:delete"), async (req, res, next) => {
    try {
      const department = await service.remove(req.tenant, req.params.departmentId);
      res.status(200).json({ data: { department } });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

