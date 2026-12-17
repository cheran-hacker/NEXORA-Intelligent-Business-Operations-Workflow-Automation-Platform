import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorize } from "../../middleware/authorize.js";
import { tenantContext } from "../../middleware/tenantContext.js";
import { Membership } from "../../models/Membership.js";
import { Notification } from "../../models/Notification.js";
import { Session } from "../../models/Session.js";
import { User } from "../../models/User.js";
import { createNotificationService } from "./service.js";

export function createNotificationRouter({ config, models = { Membership, Notification, Session, User }, authenticateUser } = {}) {
  const router = Router();
  const service = createNotificationService({ models });
  const requireUser = authenticateUser || authenticate({
    secret: config.sessionSecret,
    UserModel: models.User,
    SessionModel: models.Session,
  });
  const requireTenant = tenantContext({ MembershipModel: models.Membership });

  router.get("/", requireUser, requireTenant, authorize("notifications:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await service.list(req.tenant, req.query) });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:notificationId/read", requireUser, requireTenant, authorize("notifications:read"), async (req, res, next) => {
    try {
      const notification = await service.markRead(req.tenant, req.params.notificationId);
      res.status(200).json({ data: { notification } });
    } catch (error) {
      next(error);
    }
  });

  router.post("/read-all", requireUser, requireTenant, authorize("notifications:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await service.markAllRead(req.tenant) });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

