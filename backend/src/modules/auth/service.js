import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { HttpError } from "../../middleware/errors.js";
import { BUILT_IN_ROLES } from "./permissions.js";

const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const ACCESS_LIFETIME_SECONDS = 15 * 60;

export function hashRefreshToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

function matchesHash(left, right) {
  if (typeof left !== "string" || typeof right !== "string"
    || !/^[a-f\d]{64}$/i.test(left) || !/^[a-f\d]{64}$/i.test(right)) return false;
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

function createAccessToken(user, sessionId, secret) {
  return jwt.sign(
    { sub: String(user._id), sid: String(sessionId), ver: user.tokenVersion },
    secret,
    { algorithm: "HS256", expiresIn: ACCESS_LIFETIME_SECONDS, issuer: "nexora" },
  );
}

function createRefreshValue() {
  return randomBytes(48).toString("base64url");
}

function slugBase(name) {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 68) || "organization";
}

export function createAuthService({ models, secret, clock = () => new Date() }) {
  async function createSession(user) {
    const refresh = createRefreshValue();
    const expiresAt = new Date(clock().getTime() + SESSION_LIFETIME_MS);
    const session = await models.Session.create({
      userId: user._id,
      refreshTokenHash: hashRefreshToken(refresh),
      expiresAt,
    });
    return {
      accessToken: createAccessToken(user, session._id, secret),
      refreshCookie: `${session._id}.${refresh}`,
      session,
    };
  }

  async function register({ displayName, email, password, organizationName, organizationType }) {
    const passwordHash = await bcrypt.hash(password, 12);
    let user;
    let organization;
    let createdRoles = [];
    let membership;
    let session;

    try {
      user = await models.User.create({ displayName, email, passwordHash });
      const base = slugBase(organizationName);
      organization = await models.Organization.create({
        name: organizationName,
        slug: `${base}-${randomBytes(3).toString("hex")}`,
        type: organizationType,
        onboardingState: "not_started",
      });

      createdRoles = await models.Role.insertMany(
        Object.entries(BUILT_IN_ROLES).map(([name, permissions]) => ({
          organizationId: organization._id,
          name,
          permissions: [...permissions],
          builtIn: true,
        })),
      );
      const adminRole = createdRoles.find((role) => role.name === "Organization Admin");
      membership = await models.Membership.create({
        organizationId: organization._id,
        userId: user._id,
        roleId: adminRole._id,
        status: "active",
      });
      const auth = await createSession(user);
      session = auth.session;
      return { user, organization, membership, role: adminRole, ...auth };
    } catch (error) {
      if (session) await models.Session.deleteOne({ _id: session._id });
      if (membership) await models.Membership.deleteOne({ _id: membership._id });
      if (organization) {
        await models.Role.deleteMany({ organizationId: organization._id });
      } else if (createdRoles.length) {
        await models.Role.deleteMany({ _id: { $in: createdRoles.map((role) => role._id) } });
      }
      if (organization) await models.Organization.deleteOne({ _id: organization._id });
      if (user) await models.User.deleteOne({ _id: user._id });
      throw error;
    }
  }

  async function login({ email, password }) {
    const user = await models.User.findOne({ email }).select("+passwordHash");
    const validPassword = user && user.status === "active"
      ? await bcrypt.compare(password, user.passwordHash)
      : false;
    if (!validPassword) return null;

    const auth = await createSession(user);
    return { user, ...auth };
  }

  async function refresh(rawCookie) {
    if (!rawCookie) return null;
    const separator = rawCookie.indexOf(".");
    if (separator < 1) return null;
    const sessionId = rawCookie.slice(0, separator);
    const suppliedToken = rawCookie.slice(separator + 1);
    if (!/^[a-f\d]{24}$/i.test(sessionId) || suppliedToken.length < 32) return null;

    const session = await models.Session.findById(sessionId).select("+refreshTokenHash");
    if (!session || session.expiresAt <= clock()
      || !matchesHash(hashRefreshToken(suppliedToken), session.refreshTokenHash)) {
      return null;
    }

    const user = await models.User.findOne({ _id: session.userId, status: "active" })
      .select("_id email displayName preferences status tokenVersion");
    if (!user) {
      await models.Session.deleteOne({ _id: session._id });
      return null;
    }

    const newRefresh = createRefreshValue();
    const nextHash = hashRefreshToken(newRefresh);
    const rotated = await models.Session.updateOne(
      { _id: session._id, refreshTokenHash: session.refreshTokenHash, expiresAt: { $gt: clock() } },
      { $set: { refreshTokenHash: nextHash } },
    );
    if (rotated.modifiedCount !== 1) return null;

    return {
      user,
      session,
      accessToken: createAccessToken(user, session._id, secret),
      refreshCookie: `${session._id}.${newRefresh}`,
    };
  }

  async function logout(rawCookie) {
    if (!rawCookie) return;
    const separator = rawCookie.indexOf(".");
    if (separator < 1) return;
    const sessionId = rawCookie.slice(0, separator);
    const suppliedToken = rawCookie.slice(separator + 1);
    if (!/^[a-f\d]{24}$/i.test(sessionId) || suppliedToken.length < 32) return;

    await models.Session.deleteOne({
      _id: sessionId,
      refreshTokenHash: hashRefreshToken(suppliedToken),
    });
  }

  async function acceptInvitation({ token, displayName, password }) {
    if (typeof token !== "string" || token.length < 32 || token.length > 128) {
      throw new HttpError(400, "INVALID_INVITATION", "Invitation code is invalid or expired.");
    }
    const invitation = await models.Invitation.findOne({
      tokenHash: hashRefreshToken(token),
      status: "pending",
      expiresAt: { $gt: clock() },
    }).select("+tokenHash");
    if (!invitation) throw new HttpError(400, "INVALID_INVITATION", "Invitation code is invalid or expired.");

    if (await models.User.exists({ email: invitation.email })) {
      throw new HttpError(409, "ACCOUNT_EXISTS", "This email already has an account. Ask an organization admin to add the existing account.");
    }

    let user;
    let membership;
    let session;
    let invitationConsumed = false;
    try {
      const passwordHash = await bcrypt.hash(password, 12);
      user = await models.User.create({ displayName, email: invitation.email, passwordHash });
      membership = await models.Membership.create({
        organizationId: invitation.organizationId,
        userId: user._id,
        roleId: invitation.roleId,
        departmentIds: invitation.departmentIds,
        status: "active",
      });

      const consumed = await models.Invitation.updateOne({
        _id: invitation._id,
        tokenHash: invitation.tokenHash,
        status: "pending",
        expiresAt: { $gt: clock() },
      }, {
        $set: { status: "accepted", acceptedByUserId: user._id, acceptedAt: clock() },
      });
      if (consumed.modifiedCount !== 1) {
        throw new HttpError(409, "INVITATION_ALREADY_USED", "This invitation has already been used.");
      }
      invitationConsumed = true;

      const auth = await createSession(user);
      session = auth.session;
      const organization = await models.Organization.findById(invitation.organizationId).lean();
      const role = await models.Role.findById(invitation.roleId).select("name permissions");
      if (models.Notification) {
        await models.Notification.create({
          organizationId: invitation.organizationId,
          recipientMembershipId: invitation.createdByMembershipId,
          actorMembershipId: membership._id,
          type: "invitation_accepted",
          title: "Organization invitation accepted",
          message: `${displayName} joined using your invitation.`,
          resourceType: "membership",
          resourceId: membership._id,
        });
      }
      return { user, membership, invitation, organization, role, ...auth };
    } catch (error) {
      if (session) await models.Session.deleteOne({ _id: session._id });
      if (invitationConsumed) {
        await models.Invitation.updateOne({
          _id: invitation._id,
          status: "accepted",
          acceptedByUserId: user._id,
        }, { $set: { status: "pending", acceptedByUserId: null, acceptedAt: null } });
      }
      if (membership) await models.Membership.deleteOne({ _id: membership._id });
      if (user) await models.User.deleteOne({ _id: user._id });
      throw error;
    }
  }

  return { register, login, refresh, logout, acceptInvitation };
}

export const authLifetimes = Object.freeze({
  accessSeconds: ACCESS_LIFETIME_SECONDS,
  sessionMilliseconds: SESSION_LIFETIME_MS,
});

