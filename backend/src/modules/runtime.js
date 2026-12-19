import { ApprovalAction } from "../models/ApprovalAction.js";
import { ApprovalRequest } from "../models/ApprovalRequest.js";
import { DecisionSimulation } from "../models/DecisionSimulation.js";
import { AutomationLog } from "../models/AutomationLog.js";
import { AutomationRule } from "../models/AutomationRule.js";
import { Department } from "../models/Department.js";
import { Invitation } from "../models/Invitation.js";
import { Membership } from "../models/Membership.js";
import { Notification } from "../models/Notification.js";
import { Organization } from "../models/Organization.js";
import { Project } from "../models/Project.js";
import { Role } from "../models/Role.js";
import { SchedulerLock } from "../models/SchedulerLock.js";
import { Session } from "../models/Session.js";
import { Task } from "../models/Task.js";
import { TaskHistory } from "../models/TaskHistory.js";
import { User } from "../models/User.js";
import { Workflow } from "../models/Workflow.js";
import { WorkflowExecution } from "../models/WorkflowExecution.js";
import { WorkflowVersion } from "../models/WorkflowVersion.js";
import { createApprovalService } from "./approvals/service.js";
import { createAutomationService } from "./automations/service.js";
import { createTaskService } from "./tasks/service.js";
import { createWorkflowService } from "./workflows/service.js";
import { createIntelligenceService } from "./intelligence/service.js";
import { createDigitalTwinService } from "./intelligence/digitalTwin.js";
import { createProcessMiningService } from "./intelligence/processMining.js";
import { createDependencyGraphService } from "./intelligence/dependencyGraph.js";

export function createApplicationServices() {
  const models = {
    ApprovalAction,
    ApprovalRequest,
    AutomationLog,
    AutomationRule,
    Department,
    DecisionSimulation,
    Invitation,
    Membership,
    Notification,
    Organization,
    Project,
    Role,
    SchedulerLock,
    Session,
    Task,
    TaskHistory,
    User,
    Workflow,
    WorkflowExecution,
    WorkflowVersion,
  };
  let automationService;
  const dispatch = async (...args) => {
    if (!automationService) return [];
    try {
      return await automationService.handleEvent(...args);
    } catch (error) {
      console.error("NEXORA event dispatch failed", error);
      return [];
    }
  };
  const taskService = createTaskService({ models, onEvent: dispatch });
  const workflowService = createWorkflowService({
    models,
    taskService,
    onEvent: dispatch,
  });
  const approvalService = createApprovalService({
    models,
    onEvent: dispatch,
    onDecision: (tenant, decision) => workflowService.resumeAfterApproval(tenant, decision),
  });
  workflowService.setApprovalService(approvalService);
  automationService = createAutomationService({ models, taskService, workflowService });
  const intelligenceService = createIntelligenceService({ models });
  const digitalTwinService = createDigitalTwinService({ models });
  const processMiningService = createProcessMiningService({ models });
  const dependencyGraphService = createDependencyGraphService({ models });
  return {
    models,
    taskService,
    workflowService,
    approvalService,
    automationService,
    intelligenceService,
    digitalTwinService,
    processMiningService,
    dependencyGraphService,
  };
}
