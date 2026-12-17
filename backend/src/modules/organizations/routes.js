import { Router } from "express";
import { body, validationResult } from "express-validator";
import { authenticate } from "../../middleware/authenticate.js";
import { authorize } from "../../middleware/authorize.js";
import { tenantContext } from "../../middleware/tenantContext.js";
import { HttpError } from "../../middleware/errors.js";
import { Membership } from "../../models/Membership.js";
import { Organization } from "../../models/Organization.js";
import { Session } from "../../models/Session.js";
import { User } from "../../models/User.js";
import { createOrganizationService, validateProfileFields } from "./service.js";

function validateInput(req, _res, next) {
  const result = validationResult(req);
  if (!result.isEmpty()) {
    next(new HttpError(400, "VALIDATION_FAILED", result.array({ onlyFirstError: true })[0].msg));
    return;
  }
  next();
}

function validTimeZone(value) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function createOrganizationRouter({
  config,
  models = { Organization, Membership, Session, User },
  authenticateUser,
} = {}) {
  const router = Router();
  const organizationService = createOrganizationService({ OrganizationModel: models.Organization });
  const requireUser = authenticateUser || authenticate({
    secret: config.sessionSecret,
    UserModel: models.User,
    SessionModel: models.Session,
  });
  const requireTenant = tenantContext({ MembershipModel: models.Membership });

  router.get("/current", requireUser, requireTenant, authorize("organization:read"), async (req, res, next) => {
    try {
      const organization = await organizationService.getCurrent(req.tenant.organizationId);
      res.status(200).json({ data: { organization } });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/current/profile", requireUser, requireTenant, authorize("organization:manage"), [
    body("name").optional().isString().trim().isLength({ min: 2, max: 120 }).withMessage("Organization name must be between 2 and 120 characters."),
    body("type").optional().isIn(["company", "college"]).withMessage("Organization type must be company or college."),
    body("timeZone").optional().isString().isLength({ min: 1, max: 64 }).custom(validTimeZone).withMessage("Choose a valid time zone."),
    body("locale").optional().isString().matches(/^[a-z]{2}(?:-[A-Z]{2})?$/).withMessage("Locale must use a supported language or language-region format."),
  ], validateInput, async (req, res, next) => {
    try {
      validateProfileFields(req.body || {});
      const organization = await organizationService.updateProfile(
        req.tenant.organizationId,
        req.body,
        req.tenant.organization.onboardingState,
      );
      res.status(200).json({ data: { organization } });
    } catch (error) {
      next(error);
    }
  });

  router.post("/current/onboarding/complete", requireUser, requireTenant, authorize("organization:manage"), [
    body("confirmOrganizationDetails").equals("true").withMessage("Confirm the organization details before finishing setup."),
  ], validateInput, async (req, res, next) => {
    try {
      if (Object.keys(req.body).some((key) => key !== "confirmOrganizationDetails")) {
        throw new HttpError(400, "UNKNOWN_FIELDS", "The request contains unsupported fields.");
      }
      const organization = await organizationService.completeOnboarding(
        req.tenant.organizationId,
        req.body.confirmOrganizationDetails === true || req.body.confirmOrganizationDetails === "true",
      );
      res.status(200).json({ data: { organization } });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

