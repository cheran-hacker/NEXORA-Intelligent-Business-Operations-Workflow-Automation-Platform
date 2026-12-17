import { randomUUID } from "node:crypto";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { errorHandler, HttpError, notFoundHandler } from "./middleware/errors.js";
import { isDatabaseReady } from "./config/database.js";
import { parseCookies } from "./middleware/cookies.js";
import { verifyRequestOrigin } from "./middleware/csrf.js";
import { createAuthRouter } from "./modules/auth/routes.js";
import { createOrganizationRouter } from "./modules/organizations/routes.js";
import { createDepartmentRouter } from "./modules/departments/routes.js";
import { createPeopleRouter } from "./modules/people/routes.js";
import { createRoleRouter } from "./modules/roles/routes.js";
import { createNotificationRouter } from "./modules/notifications/routes.js";
import { createProjectRouter } from "./modules/projects/routes.js";
import { createTaskRouter } from "./modules/tasks/routes.js";
import { createWorkflowRouter } from "./modules/workflows/routes.js";
import { createApprovalRouter } from "./modules/approvals/routes.js";
import { createAutomationRouter } from "./modules/automations/routes.js";
import { createIntelligenceRouter } from "./modules/intelligence/routes.js";
import { createApplicationServices } from "./modules/runtime.js";

export function createApp({
  config,
  databaseReady = isDatabaseReady,
  services: providedServices,
} = {}) {
  if (!config) {
    throw new Error("Validated application configuration is required.");
  }

  const app = express();
  const services = providedServices || createApplicationServices();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    req.id = randomUUID();
    res.setHeader("X-Request-Id", req.id);
    next();
  });
  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      if (!origin || config.corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new HttpError(403, "ORIGIN_REJECTED", "The request origin is not allowed."));
    },
    credentials: true,
  }));
  app.use(express.json({ limit: "1mb" }));
  app.use(parseCookies);
  app.use("/api/v1", verifyRequestOrigin(config.corsOrigins));
  app.use(rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  }));

  app.get("/api/health", (_req, res) => {
    res.status(200).json({ status: "ok" });
  });

  app.get("/api/ready", (_req, res) => {
    if (!databaseReady()) {
      res.status(503).json({
        status: "not_ready",
        dependencies: { database: "disconnected" },
      });
      return;
    }
    res.status(200).json({
      status: "ready",
      dependencies: { database: "connected" },
    });
  });

  app.get("/api/v1", (_req, res) => {
    res.status(200).json({ name: "NEXORA API", version: "v1" });
  });
  app.use("/api/v1/auth", createAuthRouter({ config }));
  app.use("/api/v1/organizations", createOrganizationRouter({ config }));
  app.use("/api/v1/departments", createDepartmentRouter({ config }));
  app.use("/api/v1/people", createPeopleRouter({ config }));
  app.use("/api/v1/roles", createRoleRouter({ config }));
  app.use("/api/v1/notifications", createNotificationRouter({ config }));
  app.use("/api/v1/projects", createProjectRouter({ config }));
  app.use("/api/v1/tasks", createTaskRouter({ config, service: services.taskService }));
  app.use("/api/v1/workflows", createWorkflowRouter({ config, service: services.workflowService }));
  app.use("/api/v1/approvals", createApprovalRouter({ config, service: services.approvalService }));
  app.use("/api/v1/automations", createAutomationRouter({ config, service: services.automationService }));
  app.use("/api/v1/intelligence", createIntelligenceRouter({
    config,
    models: services.models,
    service: services.intelligenceService,
    digitalTwinService: services.digitalTwinService,
    processMiningService: services.processMiningService,
    dependencyGraphService: services.dependencyGraphService,
  }));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

