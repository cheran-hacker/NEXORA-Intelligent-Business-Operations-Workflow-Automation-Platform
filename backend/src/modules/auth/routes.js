import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { body, validationResult } from "express-validator";
import { ACCESS_COOKIE, REFRESH_COOKIE, authenticate } from "../../middleware/authenticate.js";
import { tenantContext } from "../../middleware/tenantContext.js";
import { HttpError } from "../../middleware/errors.js";
import { createAuthService } from "./service.js";
import { User } from "../../models/User.js";
import { Organization } from "../../models/Organization.js";
import { Membership } from "../../models/Membership.js";
import { Role } from "../../models/Role.js";
import { Session } from "../../models/Session.js";
import { Invitation } from "../../models/Invitation.js";
import { Notification } from "../../models/Notification.js";
import { effectivePermissions } from "./permissions.js";

function cookieOptions(config, path) {
  return {
    httpOnly: true,
    secure: config.nodeEnv === "production",
    sameSite: config.nodeEnv === "production" ? "None" : "Strict",
    path,
  };
}

function writeCookie(res, name, value, options, maxAge) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path}`,
    `Max-Age=${maxAge}`,
    "HttpOnly",
    `SameSite=${options.sameSite}`,
  ];
  if (options.secure) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

function clearCookie(res, name, options) {
  const parts = [`${name}=`, `Path=${options.path}`, "Max-Age=0", "HttpOnly", `SameSite=${options.sameSite}`];
  if (options.secure) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

function setAuthCookies(res, config, auth) {
  writeCookie(res, ACCESS_COOKIE, auth.accessToken, cookieOptions(config, "/api/v1"), 15 * 60);
  writeCookie(res, REFRESH_COOKIE, auth.refreshCookie, cookieOptions(config, "/api/v1/auth"), 30 * 24 * 60 * 60);
}

function clearAuthCookies(res, config) {
  clearCookie(res, ACCESS_COOKIE, cookieOptions(config, "/api/v1"));
  clearCookie(res, REFRESH_COOKIE, cookieOptions(config, "/api/v1/auth"));
}

function publicUser(user) {
  return {
    id: String(user._id),
    email: user.email,
    displayName: user.displayName,
    preferences: { theme: user.preferences?.theme || "dark" },
  };
}

function validationMiddleware(req, _res, next) {
  const result = validationResult(req);
  if (!result.isEmpty()) {
    next(new HttpError(400, "VALIDATION_FAILED", result.array({ onlyFirstError: true })[0].msg));
    return;
  }
  next();
}

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler(req, res) {
    res.status(429).json({
      error: {
        code: "AUTH_RATE_LIMITED",
        message: "Too many sign-in attempts. Try again later.",
        requestId: req.id,
      },
    });
  },
});

export function createAuthRouter({
  config,
  models = { User, Organization, Membership, Role, Session, Invitation, Notification },
}) {
  const router = Router();
  const authService = createAuthService({ models, secret: config.sessionSecret });
  const requireUser = authenticate({
    secret: config.sessionSecret,
    UserModel: models.User,
    SessionModel: models.Session,
  });

  router.post("/register", authRateLimit, [
    body("displayName").isString().trim().isLength({ min: 2, max: 120 }).withMessage("Enter a name between 2 and 120 characters."),
    body("email").isEmail().normalizeEmail().withMessage("Enter a valid email address."),
    body("password").isString().isLength({ min: 12, max: 128 }).withMessage("Password must be between 12 and 128 characters."),
    body("organizationName").isString().trim().isLength({ min: 2, max: 120 }).withMessage("Enter an organization name."),
    body("organizationType").isIn(["company", "college"]).withMessage("Organization type must be company or college."),
  ], validationMiddleware, async (req, res, next) => {
    try {
      const allowed = new Set(["displayName", "email", "password", "organizationName", "organizationType"]);
      if (Object.keys(req.body).some((key) => !allowed.has(key))) {
        throw new HttpError(400, "UNKNOWN_FIELDS", "The request contains unsupported fields.");
      }

      const result = await authService.register({
        displayName: req.body.displayName.trim(),
        email: req.body.email,
        password: req.body.password,
        organizationName: req.body.organizationName.trim(),
        organizationType: req.body.organizationType,
      });
      setAuthCookies(res, config, result);
      res.status(201).json({
        data: {
          user: publicUser(result.user),
          organization: {
            id: String(result.organization._id),
            name: result.organization.name,
            slug: result.organization.slug,
            type: result.organization.type,
          },
          membership: {
            id: String(result.membership._id),
            role: result.role.name,
            permissions: effectivePermissions(result.role),
          },
        },
      });
    } catch (error) {
      if (error.code === 11000) {
        next(new HttpError(409, "ACCOUNT_EXISTS", "An account or organization with these details already exists."));
        return;
      }
      next(error);
    }
  });

  router.post("/accept-invitation", authRateLimit, [
    body("invitationToken").isString().isLength({ min: 32, max: 128 }).withMessage("Invitation code is invalid."),
    body("displayName").isString().trim().isLength({ min: 2, max: 120 }).withMessage("Enter a name between 2 and 120 characters."),
    body("password").isString().isLength({ min: 12, max: 128 }).withMessage("Password must be between 12 and 128 characters."),
  ], validationMiddleware, async (req, res, next) => {
    try {
      if (Object.keys(req.body).some((key) => !["invitationToken", "displayName", "password"].includes(key))) {
        throw new HttpError(400, "UNKNOWN_FIELDS", "The request contains unsupported fields.");
      }
      const result = await authService.acceptInvitation({
        token: req.body.invitationToken,
        displayName: req.body.displayName.trim(),
        password: req.body.password,
      });
      setAuthCookies(res, config, result);
      res.status(201).json({
        data: {
          user: publicUser(result.user),
          organization: {
            id: String(result.organization._id),
            name: result.organization.name,
            slug: result.organization.slug,
            type: result.organization.type,
          },
          membership: {
            id: String(result.membership._id),
            role: result.role?.name || "Unassigned",
            permissions: effectivePermissions(result.role),
          },
        },
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/login", authRateLimit, [
    body("email").isEmail().normalizeEmail().withMessage("Enter a valid email address."),
    body("password").isString().isLength({ min: 1, max: 128 }).withMessage("Enter your password."),
  ], validationMiddleware, async (req, res, next) => {
    try {
      if (Object.keys(req.body).some((key) => !["email", "password"].includes(key))) {
        throw new HttpError(400, "UNKNOWN_FIELDS", "The request contains unsupported fields.");
      }
      const result = await authService.login({ email: req.body.email, password: req.body.password });
      if (!result) throw new HttpError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
      setAuthCookies(res, config, result);
      res.status(200).json({ data: { user: publicUser(result.user) } });
    } catch (error) {
      next(error);
    }
  });

  router.post("/refresh", authRateLimit, async (req, res, next) => {
    try {
      const result = await authService.refresh(req.cookies?.[REFRESH_COOKIE]);
      if (!result) {
        clearAuthCookies(res, config);
        throw new HttpError(401, "INVALID_SESSION", "Your session is invalid or expired.");
      }
      setAuthCookies(res, config, result);
      res.status(200).json({ data: { user: publicUser(result.user) } });
    } catch (error) {
      next(error);
    }
  });

  router.get("/session", requireUser, async (req, res, next) => {
    try {
      const memberships = await models.Membership.find({ userId: req.auth.user._id, status: "active" })
        .populate({ path: "organizationId", select: "name slug type onboardingState" })
        .populate({ path: "roleId", select: "name permissions builtIn" })
        .populate({ path: "departmentIds", select: "name code" })
        .lean();

      res.status(200).json({
        data: {
          user: publicUser(req.auth.user),
          organizations: memberships
            .filter((membership) => membership.organizationId)
            .map((membership) => ({
              id: String(membership.organizationId._id),
              name: membership.organizationId.name,
              slug: membership.organizationId.slug,
              type: membership.organizationId.type,
              onboardingState: membership.organizationId.onboardingState,
              membershipId: String(membership._id),
              role: membership.roleId?.name || "Unassigned",
              permissions: effectivePermissions(membership.roleId),
              departments: (membership.departmentIds || []).map((department) => ({
                id: String(department._id),
                name: department.name,
                code: department.code,
              })),
            })),
        },
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/profile", requireUser, (req, res) => {
    res.status(200).json({ data: { user: publicUser(req.auth.user) } });
  });

  router.patch("/profile", requireUser, [
    body("displayName").optional().isString().trim().isLength({ min: 2, max: 120 })
      .withMessage("Enter a name between 2 and 120 characters."),
    body("theme").optional().isIn(["dark", "light", "purple"])
      .withMessage("Choose a supported theme."),
  ], validationMiddleware, async (req, res, next) => {
    try {
      const changesRequested = req.body || {};
      const allowed = new Set(["displayName", "theme"]);
      if (Object.keys(changesRequested).some((key) => !allowed.has(key)) || !Object.keys(changesRequested).length) {
        throw new HttpError(400, "UNKNOWN_FIELDS", "The request must contain supported profile settings.");
      }
      const changes = {};
      if (changesRequested.displayName !== undefined) changes.displayName = changesRequested.displayName.trim();
      if (changesRequested.theme !== undefined) changes["preferences.theme"] = changesRequested.theme;
      const user = await models.User.findOneAndUpdate(
        { _id: req.auth.user._id, status: "active" },
        { $set: changes },
        { new: true, runValidators: true },
      ).select("_id email displayName preferences");
      if (!user) throw new HttpError(404, "USER_NOT_FOUND", "The account could not be found.");
      res.status(200).json({ data: { user: publicUser(user) } });
    } catch (error) {
      next(error);
    }
  });

  router.post("/logout", async (req, res, next) => {
    try {
      const refreshCookie = req.cookies?.[REFRESH_COOKIE];
      await authService.logout(refreshCookie);
      clearAuthCookies(res, config);
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  router.get("/organization-context", requireUser, tenantContext({ MembershipModel: models.Membership }), (req, res) => {
    res.status(200).json({
      data: {
        organization: req.tenant.organization,
        membership: {
          id: String(req.tenant.membership._id),
          role: req.tenant.role?.name || "Unassigned",
          permissions: req.tenant.role?.permissions || [],
        },
      },
    });
  });

  return router;
}
