import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorize } from "../../middleware/authorize.js";
import { tenantContext } from "../../middleware/tenantContext.js";
import { HttpError } from "../../middleware/errors.js";
import { Invitation } from "../../models/Invitation.js";
import { Membership } from "../../models/Membership.js";
import { Role } from "../../models/Role.js";
import { Session } from "../../models/Session.js";
import { User } from "../../models/User.js";
import { createRoleService } from "./service.js";

export function createRoleRouter({ config, models = { Invitation, Membership, Role, Session, User }, authenticateUser } = {}) {
  const router = Router();
  const service = createRoleService({ models });
  const requireUser = authenticateUser || authenticate({
    secret: config.sessionSecret,
    UserModel: models.User,
    SessionModel: models.Session,
  });
  const requireTenant = tenantContext({ MembershipModel: models.Membership });

  router.get("/", requireUser, requireTenant, authorize("members:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: { roles: await service.list(req.tenant.organizationId) } });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", requireUser, requireTenant, authorize("roles:manage"), async (req, res, next) => {
    try {
      const role = await service.create(req.tenant.organizationId, req.body || {});
      res.status(201).json({ data: { role } });
    } catch (error) {
      next(error.code === 11000
        ? new HttpError(409, "ROLE_NAME_EXISTS", "A role with this name already exists.")
        : error);
    }
  });

  router.patch("/:roleId", requireUser, requireTenant, authorize("roles:manage"), async (req, res, next) => {
    try {
      const role = await service.update(req.tenant.organizationId, req.params.roleId, req.body || {});
      res.status(200).json({ data: { role } });
    } catch (error) {
      next(error.code === 11000
        ? new HttpError(409, "ROLE_NAME_EXISTS", "A role with this name already exists.")
        : error);
    }
  });

  router.delete("/:roleId", requireUser, requireTenant, authorize("roles:manage"), async (req, res, next) => {
    try {
      res.status(200).json({ data: { role: await service.remove(req.tenant.organizationId, req.params.roleId) } });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
