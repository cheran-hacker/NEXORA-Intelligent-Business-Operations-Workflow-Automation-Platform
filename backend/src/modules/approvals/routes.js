import { Router } from "express";
import { body, validationResult } from "express-validator";
import { authenticate } from "../../middleware/authenticate.js";
import { authorize } from "../../middleware/authorize.js";
import { HttpError } from "../../middleware/errors.js";
import { tenantContext } from "../../middleware/tenantContext.js";
import { ApprovalAction } from "../../models/ApprovalAction.js";
import { ApprovalRequest } from "../../models/ApprovalRequest.js";
import { Department } from "../../models/Department.js";
import { Membership } from "../../models/Membership.js";
import { Notification } from "../../models/Notification.js";
import { Role } from "../../models/Role.js";
import { Session } from "../../models/Session.js";
import { User } from "../../models/User.js";
import { createApprovalService } from "./service.js";

function validateInput(req, _res, next) {
  const result = validationResult(req);
  if (!result.isEmpty()) {
    next(new HttpError(400, "VALIDATION_FAILED", result.array({ onlyFirstError: true })[0].msg));
    return;
  }
  next();
}

export function createApprovalRouter({
  config,
  models = { ApprovalAction, ApprovalRequest, Department, Membership, Notification, Role, Session, User },
  service,
  authenticateUser,
} = {}) {
  const router = Router();
  const approvalService = service || createApprovalService({ models });
  const requireUser = authenticateUser || authenticate({
    secret: config.sessionSecret,
    UserModel: models.User,
    SessionModel: models.Session,
  });
  const requireTenant = tenantContext({ MembershipModel: models.Membership });

  router.get("/", requireUser, requireTenant, authorize("approvals:read"), async (req, res, next) => {
    try { res.status(200).json({ data: await approvalService.list(req.tenant, req.query) }); } catch (error) { next(error); }
  });

  router.post("/", requireUser, requireTenant, authorize("approvals:read"), [
    body().custom((value) => Object.keys(value || {}).every((key) =>
      ["title", "description", "departmentId", "approverLevels"].includes(key)))
      .withMessage("Approval request contains unsupported fields."),
    body("title").isString().trim().isLength({ min: 2, max: 180 }).withMessage("Approval title must be between 2 and 180 characters."),
    body("description").optional().isString().isLength({ max: 3000 }).withMessage("Approval description cannot exceed 3000 characters."),
    body("departmentId").isMongoId().withMessage("Choose a valid department."),
    body("approverLevels").isArray({ min: 1, max: 5 }).withMessage("Provide one to five sequential approver levels."),
  ], validateInput, async (req, res, next) => {
    try { res.status(201).json({ data: { request: await approvalService.create(req.tenant, req.body) } }); } catch (error) { next(error); }
  });

  router.get("/:requestId", requireUser, requireTenant, authorize("approvals:read"), async (req, res, next) => {
    try { res.status(200).json({ data: await approvalService.get(req.tenant, req.params.requestId) }); } catch (error) { next(error); }
  });

  for (const [path, decision] of [["approve", "approved"], ["reject", "rejected"], ["request-changes", "changes_requested"]]) {
    router.post("/:requestId/" + path, requireUser, requireTenant, authorize("approvals:decide"), [
      body().custom((value) => Object.keys(value || {}).every((key) => key === "comments"))
        .withMessage("Approval action contains unsupported fields."),
      body("comments").optional().isString().isLength({ max: 3000 }).withMessage("Comments cannot exceed 3000 characters."),
    ], validateInput, async (req, res, next) => {
      try {
        const request = await approvalService.act(req.tenant, req.params.requestId, decision, req.body.comments || "");
        res.status(200).json({ data: { request } });
      } catch (error) { next(error); }
    });
  }

  router.post("/:requestId/resubmit", requireUser, requireTenant, authorize("approvals:read"), [
    body().custom((value) => Object.keys(value || {}).every((key) => key === "comments"))
      .withMessage("Resubmission contains unsupported fields."),
    body("comments").isString().trim().isLength({ min: 1, max: 3000 }).withMessage("Describe the changes before resubmitting."),
  ], validateInput, async (req, res, next) => {
    try {
      const request = await approvalService.resubmit(req.tenant, req.params.requestId, req.body.comments);
      res.status(200).json({ data: { request } });
    } catch (error) { next(error); }
  });

  router.post("/:requestId/cancel", requireUser, requireTenant, authorize("approvals:read"), [
    body().custom((value) => Object.keys(value || {}).every((key) => key === "comments"))
      .withMessage("Cancellation contains unsupported fields."),
    body("comments").optional().isString().isLength({ max: 3000 }).withMessage("Comments cannot exceed 3000 characters."),
  ], validateInput, async (req, res, next) => {
    try {
      const request = await approvalService.cancel(req.tenant, req.params.requestId, req.body.comments || "");
      res.status(200).json({ data: { request } });
    } catch (error) { next(error); }
  });

  return router;
}
