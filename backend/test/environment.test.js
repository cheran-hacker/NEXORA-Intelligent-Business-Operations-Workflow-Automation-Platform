import test from "node:test";
import assert from "node:assert/strict";
import { loadEnvironment } from "../src/config/environment.js";

const validEnvironment = {
  NODE_ENV: "test",
  PORT: "5001",
  MONGODB_URI: "mongodb://localhost:27017/nexora_test",
  SESSION_SECRET: "a".repeat(40),
  CORS_ORIGINS: "http://localhost:5173",
};

test("loads validated environment settings", () => {
  const config = loadEnvironment(validEnvironment);
  assert.equal(config.nodeEnv, "test");
  assert.equal(config.port, 5001);
  assert.equal(config.mongoUri, validEnvironment.MONGODB_URI);
  assert.deepEqual(config.corsOrigins, ["http://localhost:5173"]);
});

test("rejects a missing MongoDB URI and an invalid port", () => {
  assert.throws(() => loadEnvironment({ ...validEnvironment, MONGODB_URI: "" }), /MONGODB_URI is required/);
  assert.throws(() => loadEnvironment({ ...validEnvironment, PORT: "70000" }), /PORT must be an integer/);
});

test("requires a real production secret and HTTPS CORS origins", () => {
  assert.throws(() => loadEnvironment({
    ...validEnvironment,
    NODE_ENV: "production",
    SESSION_SECRET: "short",
    CORS_ORIGINS: "https://nexora.example",
  }), /SESSION_SECRET must contain at least 32 characters/);
  assert.throws(() => loadEnvironment({
    ...validEnvironment,
    NODE_ENV: "production",
    SESSION_SECRET: "a".repeat(40),
    CORS_ORIGINS: "http://nexora.example",
  }), /must use HTTPS in production/);
  assert.throws(() => loadEnvironment({
    ...validEnvironment,
    NODE_ENV: "production",
    SESSION_SECRET: "replace-this-example-with-a-random-32-character-secret",
    CORS_ORIGINS: "https://nexora.example",
  }), /must not use the example placeholder/);
});

test("loads overdue scheduler defaults and validates scheduler settings", () => {
  const defaults = loadEnvironment(validEnvironment);
  assert.deepEqual(defaults.overdueScheduler, {
    enabled: false,
    intervalMs: 60_000,
    batchSize: 100,
    leaseMs: 120_000,
  });

  const enabled = loadEnvironment({
    ...validEnvironment,
    OVERDUE_SCHEDULER_ENABLED: "true",
    OVERDUE_SCHEDULER_INTERVAL_MS: "30000",
    OVERDUE_SCHEDULER_BATCH_SIZE: "250",
    OVERDUE_SCHEDULER_LEASE_MS: "90000",
  });
  assert.deepEqual(enabled.overdueScheduler, {
    enabled: true,
    intervalMs: 30_000,
    batchSize: 250,
    leaseMs: 90_000,
  });

  assert.throws(() => loadEnvironment({ ...validEnvironment, OVERDUE_SCHEDULER_ENABLED: "yes" }), /true or false/);
  assert.throws(() => loadEnvironment({ ...validEnvironment, OVERDUE_SCHEDULER_BATCH_SIZE: "501" }), /OVERDUE_SCHEDULER_BATCH_SIZE/);
});

