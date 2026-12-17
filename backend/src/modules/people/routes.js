import { Router } from "express";
import { body, validationResult } from "express-validator";
import { authenticate } from "../../middleware/authenticate.js";
import { authorize } from "../../middleware/authorize.js";
import { HttpError } from "../../middleware/errors.js";
import { tenantContext } from "../../middleware/tenantContext.js";
import { Department } from "../../models/Department.js";
import { Invitation } from "../../models/Invitation.js";
import { Membership } from "../../models/Membership.js";
import { Notification } from "../../models/Notification.js";
import { Role } from "../../models/Role.js";
import { Session } from "../../models/Session.js";
import { User } from "../../models/User.js";
import { createPeopleService } from "./service.js";

function validateInput(req, _res, next) {
  const result = validationResult(req);
  if (!result.isEmpty()) {
    next(new HttpError(400, "VALIDATION_FAILED", result.array({ onlyFirstError: true })[0].msg));
    return;
  }
  next();
}

export function createPeopleRouter({
  config,
  models = { Department, Invitation, Membership, Notification, Role, Session, User },
  authenticateUser,
} = {}) {
  const router = Router();
  const service = createPeopleService({ models });
  const requireUser = authenticateUser || authenticate({
    secret: config.sessionSecret,
    UserModel: models.User,
    SessionModel: models.Session,
  });
  const requireTenant = tenantContext({ MembershipModel: models.Membership });

  router.get("/", requireUser, requireTenant, authorize("members:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await service.list(req.tenant, req.query) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", requireUser, requireTenant, authorize("members:manage"), [
    body("email").isEmail().normalizeEmail().withMessage("Enter a valid account email."),
    body("roleId").isMongoId().withMessage("Choose a valid organization role."),
    body("departmentIds").isArray({ max: 100 }).withMessage("Department IDs must be a list."),
    body("departmentIds.*").isMongoId().withMessage("Department ID is invalid."),
    body("status").optional().equals("active").withMessage("New member status must be active."),
  ], validateInput, async (req, res, next) => {
    try {
      const membership = await service.addMember(req.tenant, req.body);
      res.status(201).json({ data: { membership } });
    } catch (error) {
      next(error.code === 11000
        ? new HttpError(409, "MEMBERSHIP_EXISTS", "This account is already a member of the organization.")
        : error);
    }
  });

  router.post("/invitations", requireUser, requireTenant, authorize("members:manage"), [
    body("email").isEmail().normalizeEmail().withMessage("Enter a valid invite email."),
    body("roleId").isMongoId().withMessage("Choose a valid organization role."),
    body("departmentIds").isArray({ max: 100 }).withMessage("Department IDs must be a list."),
    body("departmentIds.*").isMongoId().withMessage("Department ID is invalid."),
  ], validateInput, async (req, res, next) => {
    try {
      const { invitation, token } = await service.invite(req.tenant, req.body);
      res.status(201).json({
        data: {
          invitation: {
            id: String(invitation._id),
            email: invitation.email,
            expiresAt: invitation.expiresAt,
          },
          token,
        },
      });
    } catch (error) {
      next(error.code === 11000
        ? new HttpError(409, "INVITATION_ALREADY_PENDING", "An invitation is already pending for this email.")
        : error);
    }
  });

  router.get("/invitations", requireUser, requireTenant, authorize("members:manage"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await service.listInvitations(req.tenant, req.query) });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/invitations/:invitationId", requireUser, requireTenant, authorize("members:manage"), async (req, res, next) => {
    try {
      res.status(200).json({ data: { invitation: await service.revokeInvitation(req.tenant, req.params.invitationId) } });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:membershipId", requireUser, requireTenant, authorize("members:manage"), [
    body("roleId").optional().isMongoId().withMessage("Role ID is invalid."),
    body("departmentIds").optional().isArray({ max: 100 }).withMessage("Department IDs must be a list."),
    body("departmentIds.*").optional().isMongoId().withMessage("Department ID is invalid."),
    body("status").optional().isIn(["active", "suspended"]).withMessage("Membership status is invalid."),
  ], validateInput, async (req, res, next) => {
    try {
      res.status(200).json({ data: { membership: await service.updateMember(req.tenant, req.params.membershipId, req.body) } });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/:membershipId", requireUser, requireTenant, authorize("members:manage"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await service.removeMember(req.tenant, req.params.membershipId) });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

