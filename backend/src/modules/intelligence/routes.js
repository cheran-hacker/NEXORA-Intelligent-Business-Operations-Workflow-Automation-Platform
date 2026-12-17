import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorize } from "../../middleware/authorize.js";
import { tenantContext } from "../../middleware/tenantContext.js";
import { ApprovalAction } from "../../models/ApprovalAction.js";
import { ApprovalRequest } from "../../models/ApprovalRequest.js";
import { AutomationLog } from "../../models/AutomationLog.js";
import { AutomationRule } from "../../models/AutomationRule.js";
import { Department } from "../../models/Department.js";
import { DecisionSimulation } from "../../models/DecisionSimulation.js";
import { Membership } from "../../models/Membership.js";
import { Project } from "../../models/Project.js";
import { Task } from "../../models/Task.js";
import { TaskHistory } from "../../models/TaskHistory.js";
import { User } from "../../models/User.js";
import { Workflow } from "../../models/Workflow.js";
import { WorkflowExecution } from "../../models/WorkflowExecution.js";
import { WorkflowVersion } from "../../models/WorkflowVersion.js";
import { Session } from "../../models/Session.js";
import { HttpError } from "../../middleware/errors.js";
import { createIntelligenceService } from "./service.js";
import { createDigitalTwinService } from "./digitalTwin.js";
import { createProcessMiningService } from "./processMining.js";
import { createDependencyGraphService } from "./dependencyGraph.js";

export function createIntelligenceRouter({
  config,
  models = {
    ApprovalAction,
    ApprovalRequest,
    AutomationLog,
    AutomationRule,
    DecisionSimulation,
    Department,
    Membership,
    Project,
    Session,
    Task,
    TaskHistory,
    User,
    Workflow,
    WorkflowExecution,
    WorkflowVersion,
  },
  service,
  digitalTwinService: digitalTwinRuntime,
  processMiningService: processMiningRuntime,
  dependencyGraphService: dependencyGraphRuntime,
  authenticateUser,
} = {}) {
  const router = Router();
  const intelligenceService = service || createIntelligenceService({ models });
  const digitalTwinService = digitalTwinRuntime || createDigitalTwinService({ models });
  const processMiningService = processMiningRuntime || createProcessMiningService({ models });
  const dependencyGraphService = dependencyGraphRuntime || createDependencyGraphService({ models });
  const requireUser = authenticateUser || authenticate({
    secret: config.sessionSecret,
    UserModel: models.User,
    SessionModel: models.Session,
  });
  const requireTenant = tenantContext({ MembershipModel: models.Membership });

  router.get("/overview", requireUser, requireTenant, authorize("intelligence:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await intelligenceService.overview(req.tenant) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/reports", requireUser, requireTenant, authorize("intelligence:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: { report: await intelligenceService.report(req.tenant) } });
    } catch (error) {
      next(error);
    }
  });

  router.post("/assistant", requireUser, requireTenant, authorize("intelligence:read"), async (req, res, next) => {
    try {
      if (!req.body || Object.keys(req.body).some((key) => key !== "question")
        || typeof req.body.question !== "string"
        || req.body.question.trim().length < 2
        || req.body.question.trim().length > 500) {
        throw new HttpError(400, "VALIDATION_FAILED", "Enter a question between 2 and 500 characters.");
      }
      res.status(200).json({
        data: { response: await intelligenceService.answer(req.tenant, req.body.question.trim()) },
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/digital-twin/:workflowId", requireUser, requireTenant, authorize("intelligence:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: { digitalTwin: await digitalTwinService.twin(req.tenant, req.params.workflowId) } });
    } catch (error) {
      next(error);
    }
  });

  router.get("/simulations", requireUser, requireTenant, authorize("intelligence:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await digitalTwinService.listSimulations(req.tenant, req.query) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/simulations", requireUser, requireTenant, authorize("intelligence:read"), async (req, res, next) => {
    try {
      res.status(201).json({ data: { simulation: await digitalTwinService.simulate(req.tenant, req.body) } });
    } catch (error) {
      next(error);
    }
  });

  router.get("/process-mining/overview", requireUser, requireTenant, authorize("intelligence:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await processMiningService.overview(req.tenant, req.query) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/process-mining/discovery", requireUser, requireTenant, authorize("intelligence:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await processMiningService.discover(req.tenant, req.query) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/process-mining/variants", requireUser, requireTenant, authorize("intelligence:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await processMiningService.variants(req.tenant, req.query) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/process-mining/bottlenecks", requireUser, requireTenant, authorize("intelligence:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await processMiningService.bottlenecks(req.tenant, req.query) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/process-mining/conformance", requireUser, requireTenant, authorize("intelligence:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await processMiningService.conformance(req.tenant, req.query) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/process-mining/executions", requireUser, requireTenant, authorize("intelligence:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await processMiningService.executions(req.tenant, req.query) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/process-mining/recommendations", requireUser, requireTenant, authorize("intelligence:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await processMiningService.recommendations(req.tenant, req.query) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/dependency-graph", requireUser, requireTenant, authorize("intelligence:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await dependencyGraphService.graph(req.tenant, req.query) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/dependency-graph/impact/:nodeId", requireUser, requireTenant, authorize("intelligence:read"), async (req, res, next) => {
    try {
      res.status(200).json({ data: await dependencyGraphService.impact(req.tenant, req.params.nodeId) });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
