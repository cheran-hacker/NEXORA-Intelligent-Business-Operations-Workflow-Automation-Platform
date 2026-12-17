import "dotenv/config";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { createApp } from "./app.js";
import { closeDatabase, connectDatabase, isDatabaseReady } from "./config/database.js";
import { loadEnvironment } from "./config/environment.js";
import { createOverdueTaskScheduler } from "./modules/automations/scheduler.js";
import { createApplicationServices } from "./modules/runtime.js";

export async function startServer() {
  const config = loadEnvironment();
  const services = createApplicationServices();
  const scheduler = createOverdueTaskScheduler({
    models: services.models,
    automationService: services.automationService,
    isDatabaseReady,
    config: config.overdueScheduler,
  });
  const server = createServer(createApp({ config, services }));
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(config.port, resolve);
  });

  let stopping = false;
  let retryDelay = 1000;
  let retryTimer;
  const connectWithRetry = async () => {
    try {
      await connectDatabase(config.mongoUri);
      retryDelay = 1000;
      console.info("NEXORA database connection is ready.");
    } catch (error) {
      console.error("NEXORA database connection is unavailable; readiness remains degraded.", error.message);
      if (!stopping) {
        retryTimer = setTimeout(connectWithRetry, retryDelay);
        retryTimer.unref();
        retryDelay = Math.min(retryDelay * 2, 30000);
      }
    }
  };
  void connectWithRetry();
  scheduler.start();

  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    clearTimeout(retryTimer);
    console.info(`Received ${signal}; shutting down NEXORA.`);
    await scheduler.stop();
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    await closeDatabase();
  };

  process.once("SIGINT", () => {
    shutdown("SIGINT").catch((error) => {
      console.error("Graceful shutdown failed", error);
      process.exitCode = 1;
    });
  });
  process.once("SIGTERM", () => {
    shutdown("SIGTERM").catch((error) => {
      console.error("Graceful shutdown failed", error);
      process.exitCode = 1;
    });
  });

  console.info(`NEXORA API listening on port ${config.port}.`);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer().catch((error) => {
    console.error("NEXORA startup failed:", error.message);
    process.exitCode = 1;
  });
}

