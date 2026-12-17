import mongoose from "mongoose";
import { HttpError } from "../../middleware/errors.js";
import { hasPermission } from "../auth/permissions.js";
import { pageResult, parsePage } from "../shared/query.js";

const HISTORY_WINDOW_DAYS = 90;
const MAX_EXECUTIONS = 500;
const HOUR_MS = 60 * 60 * 1000;

function average(values) {
  if (!values.length) return 0;
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function validDuration(start, end) {
  if (!start || !end) return null;
  const duration = new Date(end).getTime() - new Date(start).getTime();
  return Number.isFinite(duration) && duration >= 0 ? duration : null;
}

function canViewAllSimulations(tenant) {
  return hasPermission(tenant.role, "members:manage") || hasPermission(tenant.role, "organization:manage");
}

export function createDigitalTwinService({ models, clock = () => new Date() }) {
  async function findWorkflow(tenant, workflowId) {
    if (!mongoose.isValidObjectId(workflowId)) {
      throw new HttpError(400, "INVALID_WORKFLOW_ID", "Workflow ID is invalid.");
    }
    const filter = {
      _id: workflowId,
      organizationId: tenant.organizationId,
      archivedAt: null,
    };
    if (!hasPermission(tenant.role, "organization:manage")) {
      filter.departmentId = { $in: tenant.membership.departmentIds || [] };
    }
    const workflow = await models.Workflow.findOne(filter).lean();
    if (!workflow) throw new HttpError(404, "WORKFLOW_NOT_FOUND", "Workflow not found in your authorized scope.");
    if (!workflow.currentPublishedVersionId) {
      throw new HttpError(409, "PUBLISHED_WORKFLOW_REQUIRED", "Publish a workflow before viewing its digital twin.");
    }
    return workflow;
  }

  async function loadObservation(tenant, workflow) {
    const version = await models.WorkflowVersion.findOne({
      _id: workflow.currentPublishedVersionId,
      organizationId: tenant.organizationId,
      workflowId: workflow._id,
      status: "published",
    }).lean();
    if (!version) throw new HttpError(409, "PUBLISHED_VERSION_NOT_FOUND", "The published workflow version is unavailable.");

    const now = clock();
    const since = new Date(now.getTime() - HISTORY_WINDOW_DAYS * 24 * HOUR_MS);
    const executions = await models.WorkflowExecution.find({
      organizationId: tenant.organizationId,
      workflowId: workflow._id,
      workflowVersionId: version._id,
      createdAt: { $gte: since, $lte: now },
    }).sort({ createdAt: -1 }).limit(MAX_EXECUTIONS).select(
      "executionStatus startedAt completedAt currentNodeId nodeExecutionHistory createdAt",
    ).lean();
    const completed = executions.filter((execution) => execution.executionStatus === "completed");
    const cycleTimes = completed.map((execution) => validDuration(execution.startedAt, execution.completedAt))
      .filter((duration) => duration !== null);
    const nodeStats = new Map((version.nodes || []).map((node) => [node.id, {
      nodeId: node.id,
      type: node.type,
      label: node.data?.label || node.type,
      executions: 0,
      failures: 0,
      durationSamples: [],
    }]));
    const taskTimes = [];
    const approvalTimes = [];
    const measuredCycleTimes = [];
    for (const execution of completed) {
      let measuredDuration = 0;
      let hasNodeDuration = false;
      for (const entry of execution.nodeExecutionHistory || []) {
        if (entry.status !== "completed") continue;
        const duration = validDuration(entry.startedAt, entry.completedAt);
        if (duration === null) continue;
        const stats = nodeStats.get(entry.nodeId);
        if (stats) stats.durationSamples.push(duration);
        if (entry.nodeType === "task") taskTimes.push(duration);
        if (entry.nodeType === "approval") approvalTimes.push(duration);
        measuredDuration += duration;
        hasNodeDuration = true;
      }
      if (hasNodeDuration) measuredCycleTimes.push(measuredDuration);
    }
    for (const execution of executions) {
      for (const entry of execution.nodeExecutionHistory || []) {
        const stats = nodeStats.get(entry.nodeId);
        if (stats && entry.status === "failed") stats.failures += 1;
        if (stats && entry.status === "completed") stats.executions += 1;
      }
    }

    const nodes = [...nodeStats.values()].map(({ durationSamples, ...stats }) => ({
      ...stats,
      averageDurationMs: Math.round(average(durationSamples)),
      sampleCount: durationSamples.length,
    }));
    return {
      workflow,
      version,
      now,
      since,
      executions,
      completed,
      baseline: {
        observedExecutionCount: executions.length,
        completedExecutionCount: completed.length,
        measuredExecutionCount: measuredCycleTimes.length,
        averageCycleTimeMs: Math.round(average(cycleTimes)),
        averageMeasuredNodeTimeMs: Math.round(average(measuredCycleTimes)),
        averageTaskTimeMs: Math.round(average(taskTimes)),
        averageApprovalWaitMs: Math.round(average(approvalTimes)),
        failureRatePercent: executions.length
          ? Math.round((executions.filter((execution) => execution.executionStatus === "failed").length / executions.length) * 1000) / 10
          : 0,
        historyWindowDays: HISTORY_WINDOW_DAYS,
        sampleCapped: executions.length === MAX_EXECUTIONS,
      },
      nodes,
    };
  }

  async function twin(tenant, workflowId) {
    if (!hasPermission(tenant.role, "intelligence:read") || !hasPermission(tenant.role, "workflows:read")) {
      throw new HttpError(403, "FORBIDDEN", "You do not have permission to view this workflow digital twin.");
    }
    const workflow = await findWorkflow(tenant, workflowId);
    const observed = await loadObservation(tenant, workflow);
    return {
      generatedAt: observed.now,
      observationWindow: { from: observed.since, to: observed.now, days: HISTORY_WINDOW_DAYS },
      sample: { executions: observed.baseline.observedExecutionCount, capped: observed.baseline.sampleCapped },
      workflow: {
        id: String(workflow._id),
        name: workflow.name,
        departmentId: String(workflow.departmentId),
        publishedVersion: observed.version.version,
        status: workflow.status,
      },
      graph: { nodes: observed.version.nodes, edges: observed.version.edges },
      metrics: observed.baseline,
      nodes: observed.nodes,
      statusCounts: observed.executions.reduce((counts, execution) => {
        counts[execution.executionStatus] = (counts[execution.executionStatus] || 0) + 1;
        return counts;
      }, {}),
    };
  }

  async function simulate(tenant, values) {
    if (!hasPermission(tenant.role, "intelligence:read") || !hasPermission(tenant.role, "workflows:read")) {
      throw new HttpError(403, "FORBIDDEN", "You do not have permission to simulate workflow changes.");
    }
    const allowed = new Set([
      "workflowId", "name", "taskTimeReductionPercent", "approvalWaitReductionHours", "expectedWeeklyRuns",
    ]);
    if (!values || Object.keys(values).some((key) => !allowed.has(key))
      || typeof values.name !== "string" || values.name.trim().length < 2 || values.name.trim().length > 120
      || !Number.isFinite(values.taskTimeReductionPercent) || values.taskTimeReductionPercent < 0 || values.taskTimeReductionPercent > 50
      || !Number.isFinite(values.approvalWaitReductionHours) || values.approvalWaitReductionHours < 0 || values.approvalWaitReductionHours > 24
      || !Number.isInteger(values.expectedWeeklyRuns) || values.expectedWeeklyRuns < 1 || values.expectedWeeklyRuns > 10000) {
      throw new HttpError(400, "INVALID_SIMULATION_INPUT", "Provide a scenario name, up to 50% task-time reduction, up to 24 approval hours reduced, and 1 to 10,000 expected weekly runs.");
    }
    const workflow = await findWorkflow(tenant, values.workflowId);
    const observed = await loadObservation(tenant, workflow);
    if (!observed.baseline.measuredExecutionCount || !observed.baseline.averageCycleTimeMs) {
      throw new HttpError(422, "INSUFFICIENT_EXECUTION_EVIDENCE", "This published version has no completed runs with usable timing data. Run it before simulating changes.");
    }

    const taskTimeSavedMs = observed.baseline.averageTaskTimeMs * (values.taskTimeReductionPercent / 100);
    const approvalWaitSavedMs = Math.min(
      observed.baseline.averageApprovalWaitMs,
      values.approvalWaitReductionHours * HOUR_MS,
    );
    const timeSavedPerRun = Math.min(
      observed.baseline.averageCycleTimeMs,
      taskTimeSavedMs + approvalWaitSavedMs,
    );
    const projection = {
      estimatedCycleTimeMs: Math.max(0, Math.round(observed.baseline.averageCycleTimeMs - timeSavedPerRun)),
      estimatedTimeSavedPerRunMs: Math.round(timeSavedPerRun),
      estimatedWeeklyHoursSaved: Math.round((timeSavedPerRun * values.expectedWeeklyRuns / HOUR_MS) * 100) / 100,
    };
    const simulation = await models.DecisionSimulation.create({
      organizationId: tenant.organizationId,
      departmentId: workflow.departmentId,
      workflowId: workflow._id,
      workflowVersionId: observed.version._id,
      createdByMembershipId: tenant.membership._id,
      name: values.name.trim(),
      assumptions: {
        taskTimeReductionPercent: values.taskTimeReductionPercent,
        approvalWaitReductionHours: values.approvalWaitReductionHours,
        expectedWeeklyRuns: values.expectedWeeklyRuns,
      },
      baseline: {
        observedExecutionCount: observed.baseline.observedExecutionCount,
        measuredExecutionCount: observed.baseline.measuredExecutionCount,
        averageCycleTimeMs: observed.baseline.averageCycleTimeMs,
        averageTaskTimeMs: observed.baseline.averageTaskTimeMs,
        averageApprovalWaitMs: observed.baseline.averageApprovalWaitMs,
        failureRatePercent: observed.baseline.failureRatePercent,
      },
      projection,
    });
    return simulation.toObject?.() || simulation;
  }

  async function listSimulations(tenant, query) {
    if (!hasPermission(tenant.role, "intelligence:read")) {
      throw new HttpError(403, "FORBIDDEN", "You do not have permission to view decision simulations.");
    }
    const { page, limit, skip } = parsePage(query);
    const filter = {
      organizationId: tenant.organizationId,
      ...(hasPermission(tenant.role, "organization:manage")
        ? {}
        : { departmentId: { $in: tenant.membership.departmentIds || [] } }),
      ...(!canViewAllSimulations(tenant) ? { createdByMembershipId: tenant.membership._id } : {}),
    };
    const [items, total] = await Promise.all([
      models.DecisionSimulation.find(filter)
        .populate({ path: "workflowId", select: "name" })
        .populate({ path: "workflowVersionId", select: "version" })
        .sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      models.DecisionSimulation.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  }

  return { twin, simulate, listSimulations };
}
