import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import express from "express";
import { createAuthRouter } from "../src/modules/auth/routes.js";
import { parseCookies } from "../src/middleware/cookies.js";
import { errorHandler } from "../src/middleware/errors.js";

async function withRouter(models, run, configOverrides = {}) {
  const config = {
    nodeEnv: "test",
    sessionSecret: "a".repeat(40),
    ...configOverrides,
  };
  const app = express();
  app.use(express.json());
  app.use(parseCookies);
  app.use("/api/v1/auth", createAuthRouter({ config, models }));
  app.use(errorHandler);
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}/api/v1/auth`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

function registrationModels() {
  const created = [];
  return {
    created,
    User: {
      create: async (record) => {
        created.push("user");
        return { _id: "user-1", ...record, tokenVersion: 0 };
      },
    },
    Organization: {
      create: async (record) => {
        created.push("organization");
        return { _id: "organization-1", ...record };
      },
    },
    Role: {
      insertMany: async (records) => {
        created.push("roles");
        return records.map((record, index) => ({ _id: `role-${index}`, ...record }));
      },
    },
    Membership: {
      create: async (record) => {
        created.push("membership");
        return { _id: "membership-1", ...record };
      },
    },
    Session: {
      create: async (record) => {
        created.push("session");
        return { _id: "0123456789abcdef01234567", ...record };
      },
    },
  };
}

test("registration creates a company/college tenant and secure HttpOnly session cookies", async () => {
  const models = registrationModels();
  await withRouter(models, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        displayName: "Organization Owner",
        email: "OWNER@example.test",
        password: "a secure passphrase",
        organizationName: "Example College",
        organizationType: "college",
      }),
    });
    assert.equal(response.status, 201);
    const body = await response.json();
    assert.equal(body.data.organization.type, "college");
    assert.equal(body.data.membership.role, "Organization Admin");
    assert.equal(body.data.user.email, "owner@example.test");
    assert.equal("passwordHash" in body.data.user, false);
    const cookies = response.headers.getSetCookie();
    assert.equal(cookies.length, 2);
    assert.ok(cookies.every((cookie) => /HttpOnly/.test(cookie)));
    assert.ok(cookies.some((cookie) => cookie.startsWith("nexora_access=")));
    assert.ok(cookies.some((cookie) => cookie.startsWith("nexora_refresh=")));
  });
  assert.deepEqual(models.created, ["user", "organization", "roles", "membership", "session"]);
});

test("registration rejects caller-supplied tenant roles before creating records", async () => {
  const models = registrationModels();
  await withRouter(models, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        displayName: "Organization Owner",
        email: "owner@example.test",
        password: "a secure passphrase",
        organizationName: "Example Company",
        organizationType: "company",
        role: "Super Admin",
      }),
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "UNKNOWN_FIELDS");
  });
  assert.deepEqual(models.created, []);
});

test("production session cookies use Secure, HttpOnly and SameSite=None", async () => {
  const models = registrationModels();
  await withRouter(models, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        displayName: "Organization Owner",
        email: "owner@example.test",
        password: "a secure passphrase",
        organizationName: "Example College",
        organizationType: "college",
      }),
    });
    assert.equal(response.status, 201);
    const cookies = response.headers.getSetCookie();
    assert.equal(cookies.length, 2);
    assert.ok(cookies.every((cookie) => /HttpOnly/.test(cookie)));
    assert.ok(cookies.every((cookie) => /Secure/.test(cookie)));
    assert.ok(cookies.every((cookie) => /SameSite=None/.test(cookie)));
  }, { nodeEnv: "production" });
});

function protectedModels(membership) {
  const user = {
    _id: "0123456789abcdef01234567",
    email: "member@example.test",
    displayName: "Member",
    preferences: { theme: "dark" },
    status: "active",
    tokenVersion: 0,
  };
  return {
    User: {
      findOne: () => ({ select: async () => user }),
      findOneAndUpdate(selector, update, options) {
        assert.deepEqual(selector, { _id: user._id, status: "active" });
        assert.equal(options.runValidators, true);
        const updated = {
          ...user,
          displayName: update.$set.displayName || user.displayName,
          preferences: {
            ...user.preferences,
            ...(update.$set["preferences.theme"] ? { theme: update.$set["preferences.theme"] } : {}),
          },
        };
        return { select: async () => updated };
      },
    },
    Session: {
      exists: async () => ({ _id: "0123456789abcdef01234567" }),
    },
    Membership: {
      findOne(selector) {
        assert.deepEqual(selector, {
          organizationId: "fedcba987654321001234567",
          userId: user._id,
          status: "active",
        });
        return {
          populate() {
            return { populate: async () => membership };
          },
        };
      },
    },
  };
}

function accessCookie() {
  return jwt.sign(
    {
      sub: "0123456789abcdef01234567",
      sid: "0123456789abcdef01234567",
      ver: 0,
    },
    "a".repeat(40),
    { algorithm: "HS256", expiresIn: "5m", issuer: "nexora" },
  );
}

test("authenticated members can resolve only organizations with their own active membership", async () => {
  const models = protectedModels(null);
  await withRouter(models, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/organization-context`, {
      headers: {
        Cookie: `nexora_access=${accessCookie()}`,
        "X-Organization-Id": "fedcba987654321001234567",
      },
    });
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error.code, "MEMBERSHIP_NOT_FOUND");
  });
});

test("authenticated tenant context returns role permissions from the database membership", async () => {
  const membership = {
    _id: "aaaaaaaaaaaaaaaaaaaaaaaa",
    organizationId: {
      _id: "fedcba987654321001234567",
      name: "Member organization",
      slug: "member-org",
      type: "company",
    },
    roleId: { name: "Employee / Faculty", permissions: ["tasks:read"] },
  };
  await withRouter(protectedModels(membership), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/organization-context`, {
      headers: {
        Cookie: `nexora_access=${accessCookie()}`,
        "X-Organization-Id": "fedcba987654321001234567",
      },
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.data.organization.name, "Member organization");
    assert.deepEqual(result.data.membership.permissions, ["tasks:read"]);
  });
});

test("session returns canonical permissions for existing built-in roles", async () => {
  const membership = {
    _id: "aaaaaaaaaaaaaaaaaaaaaaaa",
    organizationId: {
      _id: "fedcba987654321001234567",
      name: "Member organization",
      slug: "member-org",
      type: "company",
      onboardingState: "complete",
    },
    roleId: { name: "Manager / HOD", builtIn: true, permissions: ["workflows:read"] },
    departmentIds: [],
  };
  const models = protectedModels(membership);
  models.Membership.find = () => ({
    populate() { return this; },
    lean: async () => [membership],
  });

  await withRouter(models, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/session`, {
      headers: { Cookie: `nexora_access=${accessCookie()}` },
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.data.user.preferences.theme, "dark");
    assert.ok(result.data.organizations[0].permissions.includes("workflows:manage"));
    assert.ok(result.data.organizations[0].permissions.includes("workflows:execute"));
  });
});

test("revoked sessions cannot use a still-valid access token", async () => {
  const models = protectedModels(null);
  models.Session.exists = async () => null;
  await withRouter(models, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/organization-context`, {
      headers: {
        Cookie: `nexora_access=${accessCookie()}`,
        "X-Organization-Id": "fedcba987654321001234567",
      },
    });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, "INVALID_SESSION");
  });
});

test("authenticated profile settings update only the caller's name and supported theme", async () => {
  const models = protectedModels(null);
  await withRouter(models, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/profile`, {
      method: "PATCH",
      headers: {
        Cookie: `nexora_access=${accessCookie()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ displayName: "Updated Member", theme: "purple" }),
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.deepEqual(result.data.user, {
      id: "0123456789abcdef01234567",
      email: "member@example.test",
      displayName: "Updated Member",
      preferences: { theme: "purple" },
    });
  });
});

test("profile settings reject unknown fields and invalid themes", async () => {
  const models = protectedModels(null);
  await withRouter(models, async (baseUrl) => {
    const unknownField = await fetch(`${baseUrl}/profile`, {
      method: "PATCH",
      headers: {
        Cookie: `nexora_access=${accessCookie()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ theme: "purple", email: "other@example.test" }),
    });
    assert.equal(unknownField.status, 400);
    assert.equal((await unknownField.json()).error.code, "UNKNOWN_FIELDS");

    const invalidTheme = await fetch(`${baseUrl}/profile`, {
      method: "PATCH",
      headers: {
        Cookie: `nexora_access=${accessCookie()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ theme: "custom" }),
    });
    assert.equal(invalidTheme.status, 400);
    assert.equal((await invalidTheme.json()).error.code, "VALIDATION_FAILED");
  });
});
