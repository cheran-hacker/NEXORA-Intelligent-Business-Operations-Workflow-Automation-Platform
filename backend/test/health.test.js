import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";

const config = {
  corsOrigins: ["http://localhost:5173"],
};

async function withServer(app, run) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test("health stays live while database readiness is reported separately", async () => {
  let connected = false;
  await withServer(createApp({ config, databaseReady: () => connected }), async (baseUrl) => {
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: "ok" });

    const unavailable = await fetch(`${baseUrl}/api/ready`);
    assert.equal(unavailable.status, 503);
    assert.deepEqual(await unavailable.json(), {
      status: "not_ready",
      dependencies: { database: "disconnected" },
    });

    connected = true;
    const ready = await fetch(`${baseUrl}/api/ready`);
    assert.equal(ready.status, 200);
    assert.deepEqual(await ready.json(), {
      status: "ready",
      dependencies: { database: "connected" },
    });
  });
});

test("unknown API routes use the centralized error envelope", async () => {
  await withServer(createApp({ config, databaseReady: () => false }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/missing`);
    assert.equal(response.status, 404);
    const body = await response.json();
    assert.equal(body.error.code, "NOT_FOUND");
    assert.equal(body.error.message, "The requested resource was not found.");
    assert.ok(body.error.requestId);
    assert.equal(response.headers.get("x-request-id"), body.error.requestId);
  });
});

test("unsafe requests with cookies require an allowed origin", async () => {
  await withServer(createApp({ config, databaseReady: () => true }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: { Cookie: "nexora_access=present" },
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, "ORIGIN_REJECTED");
  });
});

