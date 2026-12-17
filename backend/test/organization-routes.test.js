import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createOrganizationRouter } from "../src/modules/organizations/routes.js";
import { createOrganizationService } from "../src/modules/organizations/service.js";
import { errorHandler } from "../src/middleware/errors.js";

const userId = "0123456789abcdef01234567";
const organizationId = "fedcba987654321001234567";

async function withRouter({ membership, rolePermissions = ["organization:read", "organization:manage"], organization }, run) {
  const calls = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.auth = { user: { _id: userId } };
    next();
  });
  app.use("/api/v1/organizations", createOrganizationRouter({
    config: { sessionSecret: "a".repeat(40) },
    authenticateUser: (_req, _res, next) => next(),
    models: {
      Membership: {
        findOne(selector) {
          assert.deepEqual(selector, { organizationId, userId, status: "active" });
          return {
            populate() {
              return {
                populate: async () => membership
                  ? { ...membership, roleId: { name: "Organization Admin", permissions: rolePermissions } }
                  : null,
              };
            },
          };
        },
      },
      Organization: {
        findOne(selector) {
          calls.push({ read: selector });
          return { lean: async () => organization };
        },
        findOneAndUpdate(selector, update, options) {
          calls.push({ selector, update, options });
          return { lean: async () => organization && { ...organization, ...update.$set } };
        },
      },
    },
  }));
  app.use(errorHandler);
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}/api/v1/organizations`, calls);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

function activeMembership() {
  return {
    _id: "aaaaaaaaaaaaaaaaaaaaaaaa",
    organizationId: { _id: organizationId, name: "Example College", type: "college" },
  };
}

function currentOrganization() {
  return {
    _id: organizationId,
    name: "Example College",
    slug: "example-college",
    type: "college",
    onboardingState: "not_started",
    settings: { timeZone: "UTC", locale: "en" },
  };
}

test("organization profile read returns only the authenticated tenant's record", async () => {
  const org = currentOrganization();
  await withRouter({ membership: activeMembership(), organization: org }, async (baseUrl, calls) => {
    const response = await fetch(`${baseUrl}/current`, {
      headers: { "X-Organization-Id": organizationId },
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.organization.name, "Example College");
    assert.deepEqual(calls, [{ read: { _id: organizationId } }]);
  });
});

test("organization profile writes are denied without an active tenant membership", async () => {
  await withRouter({ membership: null, organization: currentOrganization() }, async (baseUrl, calls) => {
    const response = await fetch(`${baseUrl}/current/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-Organization-Id": organizationId },
      body: JSON.stringify({ name: "Unauthorized update" }),
    });
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error.code, "MEMBERSHIP_NOT_FOUND");
    assert.equal(calls.length, 0);
  });
});

test("organization managers cannot update admin-only profile settings", async () => {
  await withRouter({
    membership: activeMembership(),
    rolePermissions: ["organization:read"],
    organization: currentOrganization(),
  }, async (baseUrl, calls) => {
    const response = await fetch(`${baseUrl}/current/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-Organization-Id": organizationId },
      body: JSON.stringify({ name: "Unauthorized update" }),
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, "FORBIDDEN");
    assert.equal(calls.length, 0);
  });
});

test("profile changes and onboarding completion are scoped by the authorized organization id", async () => {
  await withRouter({ membership: activeMembership(), organization: currentOrganization() }, async (baseUrl, calls) => {
    const updated = await fetch(`${baseUrl}/current/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-Organization-Id": organizationId },
      body: JSON.stringify({ name: "Example Institute", timeZone: "Asia/Kolkata", locale: "en-IN" }),
    });
    assert.equal(updated.status, 200);
    assert.equal(calls[0].selector._id, organizationId);
    assert.equal(calls[0].update.$set.name, "Example Institute");
    assert.equal(calls[0].update.$set["settings.timeZone"], "Asia/Kolkata");

    const completed = await fetch(`${baseUrl}/current/onboarding/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Organization-Id": organizationId },
      body: JSON.stringify({ confirmOrganizationDetails: true }),
    });
    assert.equal(completed.status, 200);
    assert.deepEqual(calls[1].selector, {
      _id: organizationId,
      name: { $type: "string", $ne: "" },
      type: { $in: ["company", "college"] },
    });
    assert.equal(calls[1].update.$set.onboardingState, "complete");
  });
});

test("editing a completed organization's profile does not restart onboarding", async () => {
  let update;
  const service = createOrganizationService({
    OrganizationModel: {
      findOneAndUpdate(_selector, operation) {
        update = operation;
        return {
          lean: async () => ({
            ...currentOrganization(),
            name: operation.$set.name,
            onboardingState: "complete",
          }),
        };
      },
    },
  });
  const saved = await service.updateProfile(organizationId, { name: "Renamed College" }, "complete");
  assert.equal(saved.onboardingState, "complete");
  assert.equal(update.$set.onboardingState, undefined);
});
