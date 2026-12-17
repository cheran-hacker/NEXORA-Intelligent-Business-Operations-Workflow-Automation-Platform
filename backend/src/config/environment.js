const VALID_ENVIRONMENTS = new Set(["development", "test", "production"]);

function parsePort(value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  return port;
}

function parseMongoUri(value) {
  if (!value) {
    throw new Error("MONGODB_URI is required.");
  }
  if (!/^mongodb(?:\+srv)?:\/\//.test(value)) {
    throw new Error("MONGODB_URI must use mongodb:// or mongodb+srv://.");
  }
  return value;
}

function parseOrigins(value, environment) {
  const origins = (value || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  for (const origin of origins) {
    let parsed;
    try {
      parsed = new URL(origin);
    } catch {
      throw new Error(`CORS_ORIGINS contains an invalid origin: ${origin}`);
    }

    if (!["http:", "https:"].includes(parsed.protocol) || parsed.origin !== origin) {
      throw new Error(`CORS_ORIGINS entries must be plain HTTP(S) origins: ${origin}`);
    }
    if (environment === "production" && parsed.protocol !== "https:") {
      throw new Error("CORS_ORIGINS must use HTTPS in production.");
    }
  }

  if (origins.length === 0) {
    throw new Error("CORS_ORIGINS must contain at least one allowed origin.");
  }
  return origins;
}

function parseBoolean(value, defaultValue = false) {
  if (value === undefined || value === "") return defaultValue;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new Error("Boolean environment setting must be true or false.");
}

function parseBoundedInt(value, defaultValue, { name, min, max }) {
  if (value === undefined || value === "") return defaultValue;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }
  return parsed;
}

export function loadEnvironment(env = process.env) {
  const nodeEnv = env.NODE_ENV || "development";
  if (!VALID_ENVIRONMENTS.has(nodeEnv)) {
    throw new Error("NODE_ENV must be development, test, or production.");
  }

  const sessionSecret = env.SESSION_SECRET || "";
  if (sessionSecret.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters.");
  }
  if (nodeEnv === "production" && /replace|example|placeholder/i.test(sessionSecret)) {
    throw new Error("SESSION_SECRET must not use the example placeholder in production.");
  }

  return Object.freeze({
    nodeEnv,
    port: parsePort(env.PORT || "5001"),
    mongoUri: parseMongoUri(env.MONGODB_URI),
    sessionSecret,
    corsOrigins: Object.freeze(parseOrigins(env.CORS_ORIGINS, nodeEnv)),
    overdueScheduler: Object.freeze({
      enabled: parseBoolean(env.OVERDUE_SCHEDULER_ENABLED, false),
      intervalMs: parseBoundedInt(env.OVERDUE_SCHEDULER_INTERVAL_MS, 60_000, {
        name: "OVERDUE_SCHEDULER_INTERVAL_MS",
        min: 5_000,
        max: 86_400_000,
      }),
      batchSize: parseBoundedInt(env.OVERDUE_SCHEDULER_BATCH_SIZE, 100, {
        name: "OVERDUE_SCHEDULER_BATCH_SIZE",
        min: 1,
        max: 500,
      }),
      leaseMs: parseBoundedInt(env.OVERDUE_SCHEDULER_LEASE_MS, 120_000, {
        name: "OVERDUE_SCHEDULER_LEASE_MS",
        min: 10_000,
        max: 3_600_000,
      }),
    }),
  });
}

