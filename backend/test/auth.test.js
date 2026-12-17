import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { createAuthService, hashRefreshToken } from "../src/modules/auth/service.js";
import { BUILT_IN_ROLES, hasPermission } from "../src/modules/auth/permissions.js";
import { tenantContext } from "../src/middleware/tenantContext.js";

function createModels() {
  const calls = { users: [], organizations: [], roleSets: [], memberships: [], sessions: [] };
  return {
    calls,
    models: {
      User: {
        create: async (document) => {
          calls.users.push(document);
          return { _id: "user-1", ...document, tokenVersion: 0 };
        },
        deleteOne: async (selector) => calls.users.push({ deleted: selector }),
      },
      Organization: {
        create: async (document) => {
          calls.organizations.push(document);
          return { _id: "organization-1", ...document };
        },
        deleteOne: async (selector) => calls.organizations.push({ deleted: selector }),
      },
      Role: {
        insertMany: async (roles) => {
          calls.roleSets.push(roles);
          return roles.map((role, index) => ({ _id: `role-${index}`, ...role }));
        },
        deleteMany: async (selector) => calls.roleSets.push({ deleted: selector }),
      },
      Membership: {
        create: async (document) => {
          calls.memberships.push(document);
          return { _id: "membership-1", ...document };
        },
        deleteOne: async (selector) => calls.memberships.push({ deleted: selector }),
      },
      Session: {
        create: async (document) => {
          calls.sessions.push(document);
          return { _id: "0123456789abcdef01234567", ...document };
        },
        deleteOne: async (selector) => calls.sessions.push({ deleted: selector }),
      },
    },
  };
}

test("registration creates a tenant-scoped owner membership without accepting caller roles", async () => {
  const { models, calls } = createModels();
  const service = createAuthService({ models, secret: "x".repeat(40) });
  const result = await service.register({
    displayName: "Owner",
    email: "owner@example.test",
    password: "a secure passphrase",
    organizationName: "Example College",
    organizationType: "college",
  });

  assert.equal(result.membership.roleId, "role-0");
  assert.equal(calls.memberships[0].status, "active");
  assert.equal(calls.roleSets[0].length, 3);
  assert.equal(calls.roleSets[0][0].name, "Organization Admin");
  assert.deepEqual(calls.roleSets[0][0].permissions, [...BUILT_IN_ROLES["Organization Admin"]]);
  assert.notEqual(calls.users[0].passwordHash, "a secure passphrase");
  assert.match(result.refreshCookie, /^0123456789abcdef01234567\./);
});

test("failed tenant provisioning removes records already created", async () => {
  const { models, calls } = createModels();
  models.Role.insertMany = async () => { throw new Error("role provisioning failed"); };
  const service = createAuthService({ models, secret: "x".repeat(40) });

  await assert.rejects(() => service.register({
    displayName: "Owner",
    email: "owner@example.test",
    password: "a secure passphrase",
    organizationName: "Example Company",
    organizationType: "company",
  }), /role provisioning failed/);

  assert.equal(calls.organizations.at(-1).deleted._id, "organization-1");
  assert.equal(calls.users.at(-1).deleted._id, "user-1");
});

test("built-in employee permissions do not grant organization administration", () => {
  const role = { permissions: BUILT_IN_ROLES["Employee / Faculty"] };
  assert.equal(hasPermission(role, "tasks:read"), true);
  assert.equal(hasPermission(role, "members:manage"), false);
  assert.equal(hasPermission(role, "organization:manage"), false);
});

test("tenant context applies the current canonical permissions to existing built-in roles", async () => {
  const middleware = tenantContext({
    MembershipModel: {
      findOne() {
        return {
          populate() { return this; },
          then(resolve) {
            resolve({
              organizationId: { _id: "org-1" },
              roleId: { name: "Manager / HOD", builtIn: true, permissions: ["workflows:read"] },
              departmentIds: [],
            });
          },
        };
      },
    },
  });
  const request = {
    auth: { user: { _id: "user-1" } },
    get: () => "0123456789abcdef01234567",
  };
  await new Promise((resolve, reject) => middleware(request, {}, (error) => error ? reject(error) : resolve()));
  assert.equal(request.tenant.role.permissions.includes("workflows:manage"), true);
  assert.equal(request.tenant.role.permissions.includes("workflows:execute"), true);
  assert.equal(request.tenant.role.permissions.includes("notifications:read"), true);
});

test("tenant context always selects membership by authenticated user and requested organization", async () => {
  let selector;
  const middleware = tenantContext({
    MembershipModel: {
      findOne(query) {
        selector = query;
        return {
          populate() { return this; },
        };
      },
    },
  });
  const req = {
    auth: { user: { _id: "0123456789abcdef01234567" } },
    get: () => "fedcba987654321001234567",
  };

  let error;
  await middleware(req, {}, (caught) => { error = caught; });
  assert.equal(selector.organizationId, "fedcba987654321001234567");
  assert.equal(selector.userId, req.auth.user._id);
  assert.equal(selector.status, "active");
  assert.equal(error.status, 404);
});

test("refresh token hashes are deterministic but do not expose the raw token", () => {
  const hash = hashRefreshToken("random-secret");
  assert.equal(hash, hashRefreshToken("random-secret"));
  assert.notEqual(hash, "random-secret");
  assert.equal(hash.length, 64);
});

test("login verifies password hashes and does not issue sessions for invalid credentials", async () => {
  const passwordHash = await bcrypt.hash("correct horse battery", 4);
  let createdSessions = 0;
  const user = {
    _id: "user-1",
    email: "member@example.test",
    displayName: "Member",
    status: "active",
    tokenVersion: 0,
    passwordHash,
  };
  const models = {
    User: {
      findOne: () => ({ select: async () => user }),
    },
    Session: {
      create: async (record) => {
        createdSessions += 1;
        return { _id: "0123456789abcdef01234567", ...record };
      },
    },
  };
  const service = createAuthService({ models, secret: "x".repeat(40) });

  assert.equal(await service.login({ email: user.email, password: "wrong password" }), null);
  assert.equal(createdSessions, 0);

  const result = await service.login({ email: user.email, password: "correct horse battery" });
  assert.ok(result.accessToken);
  assert.ok(result.refreshCookie);
  assert.equal(createdSessions, 1);
});

test("logout revokes only the session matching the supplied refresh secret", async () => {
  const { models, calls } = createModels();
  const service = createAuthService({ models, secret: "x".repeat(40) });
  const refreshCookie = `0123456789abcdef01234567.${"r".repeat(48)}`;

  await service.logout(refreshCookie);
  assert.deepEqual(calls.sessions.at(-1), {
    deleted: {
      _id: "0123456789abcdef01234567",
      refreshTokenHash: hashRefreshToken("r".repeat(48)),
    },
  });
  await service.logout(`0123456789abcdef01234567.${"s".repeat(20)}`);
  assert.equal(calls.sessions.length, 1);
});

test("refresh rotates its stored hash and rejects reuse of the previous token", async () => {
  const rawToken = "r".repeat(48);
  const storedSession = {
    _id: "0123456789abcdef01234567",
    userId: "user-1",
    refreshTokenHash: hashRefreshToken(rawToken),
    expiresAt: new Date(Date.now() + 60_000),
  };
  let storedHash = storedSession.refreshTokenHash;
  const models = {
    Session: {
      findById: () => ({ select: async () => storedSession }),
      updateOne: async (filter, update) => {
        if (filter.refreshTokenHash !== storedHash) return { modifiedCount: 0 };
        storedHash = update.$set.refreshTokenHash;
        storedSession.refreshTokenHash = storedHash;
        return { modifiedCount: 1 };
      },
    },
    User: {
      findOne: () => ({
        select: async () => ({
          _id: "user-1",
          email: "member@example.test",
          displayName: "Member",
          status: "active",
          tokenVersion: 0,
        }),
      }),
    },
  };
  const service = createAuthService({ models, secret: "x".repeat(40) });
  const result = await service.refresh(`${storedSession._id}.${rawToken}`);

  assert.ok(result.accessToken);
  assert.notEqual(result.refreshCookie, `${storedSession._id}.${rawToken}`);
  assert.notEqual(storedHash, hashRefreshToken(rawToken));
  assert.equal(await service.refresh(`${storedSession._id}.${rawToken}`), null);
});

