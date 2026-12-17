import mongoose from "mongoose";
import { HttpError } from "../../middleware/errors.js";
import { hasPermission } from "../auth/permissions.js";
import { pageResult, parsePage } from "../shared/query.js";

const DEFAULT_WINDOW_DAYS = 90;
const MAX_WINDOW_DAYS = 365;
const MAX_EXECUTIONS = 500;
const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_BOTTLENECK_SAMPLES = 2;
const VALID_STATUSES = new Set(["pending", "running", "completed", "failed", "cancelled"]);

function average(values) {
  if (!values.length) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function validDuration(start, end) {
  if (!start || !end) return null;
  const ms = new Date(end).getTime() - new Date(start).getTime();
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

function parseWindow(query = {}, now = new Date()) {
  const to = query.to ? new Date(query.to) : now;
  const from = query.from
    ? new Date(query.from)
    : new Date(to.getTime() - DEFAULT_WINDOW_DAYS * DAY_MS);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
    throw new HttpError(400, "INVALID_DATE_RANGE", "Provide a valid start and end date where start is before end.");
  }
  if (to.getTime() - from.getTime() > MAX_WINDOW_DAYS * DAY_MS) {
    throw new HttpError(400, "DATE_RANGE_TOO_LARGE", `Process mining window cannot exceed ${MAX_WINDOW_DAYS} days.`);
  }
  return { from, to };
}

function assertAccess(tenant) {
  if (!hasPermission(tenant?.role, "intelligence:read") || !hasPermission(tenant?.role, "workflows:read")) {
    throw new HttpError(403, "FORBIDDEN", "You do not have permission to access process mining.");
  }
}

export function createProcessMiningService({ models, clock = () => new Date() }) {
  async function loadScopedDataset(tenant, query = {}) {
    assertAccess(tenant);
    const now = clock();
    const { from, to } = parseWindow(query, now);

    if (query.workflowId && !mongoose.isValidObjectId(query.workflowId)) {
      throw new HttpError(400, "INVALID_FILTER", "Workflow filter ID is invalid.");
    }
    if (query.versionId && !mongoose.isValidObjectId(query.versionId)) {
      throw new HttpError(400, "INVALID_FILTER", "Workflow version filter ID is invalid.");
    }
    if (query.departmentId && !mongoose.isValidObjectId(query.departmentId)) {
      throw new HttpError(400, "INVALID_FILTER", "Department filter ID is invalid.");
    }
    if (query.status && !VALID_STATUSES.has(query.status)) {
      throw new HttpError(400, "INVALID_FILTER", "Execution status filter is invalid.");
    }

    const isOrgAdmin = hasPermission(tenant.role, "organization:manage");
    const allowedDepts = (tenant.membership?.departmentIds || []).map(String);

    const workflowFilter = {
      organizationId: tenant.organizationId,
      archivedAt: null,
    };
    if (query.workflowId) workflowFilter._id = query.workflowId;
    if (!isOrgAdmin) {
      if (query.departmentId && !allowedDepts.includes(String(query.departmentId))) {
        return emptyDataset(now, from, to);
      }
      workflowFilter.departmentId = query.departmentId || { $in: allowedDepts };
    } else if (query.departmentId) {
      workflowFilter.departmentId = query.departmentId;
    }

    const workflows = await models.Workflow.find(workflowFilter)
      .select("_id name departmentId status currentPublishedVersionId")
      .lean();
    if (!workflows.length) {
      return emptyDataset(now, from, to);
    }

    const workflowMap = new Map(workflows.map((w) => [String(w._id), w]));
    const executionFilter = {
      organizationId: tenant.organizationId,
      workflowId: { $in: workflows.map((w) => w._id) },
      createdAt: { $gte: from, $lte: to },
    };
    if (query.versionId) executionFilter.workflowVersionId = query.versionId;
    if (query.status) executionFilter.executionStatus = query.status;

    const executions = await models.WorkflowExecution.find(executionFilter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(MAX_EXECUTIONS)
      .lean();

    if (!executions.length) {
      return emptyDataset(now, from, to, workflows);
    }

    const versionIds = [...new Set(executions.map((e) => String(e.workflowVersionId)))];
    const executionIds = executions.map((e) => e._id);

    const [versions, tasks, approvals] = await Promise.all([
      models.WorkflowVersion.find({
        _id: { $in: versionIds },
        organizationId: tenant.organizationId,
      }).select("_id workflowId version status nodes edges").lean(),
      models.Task
        ? models.Task.find({
          organizationId: tenant.organizationId,
          workflowExecutionId: { $in: executionIds },
          deletedAt: null,
        }).select("_id workflowExecutionId workflowNodeId title status createdAt completedAt").lean()
        : Promise.resolve([]),
      models.ApprovalRequest
        ? models.ApprovalRequest.find({
          organizationId: tenant.organizationId,
          workflowExecutionId: { $in: executionIds },
        }).select("_id workflowExecutionId workflowNodeId title status revision createdAt").lean()
        : Promise.resolve([]),
    ]);

    const taskIds = tasks.map((t) => t._id);
    const approvalIds = approvals.map((a) => a._id);

    const [taskHistories, approvalActions] = await Promise.all([
      taskIds.length && models.TaskHistory
        ? models.TaskHistory.find({
          organizationId: tenant.organizationId,
          taskId: { $in: taskIds },
        }).sort({ createdAt: 1 }).lean()
        : Promise.resolve([]),
      approvalIds.length && models.ApprovalAction
        ? models.ApprovalAction.find({
          organizationId: tenant.organizationId,
          requestId: { $in: approvalIds },
        }).sort({ createdAt: 1 }).lean()
        : Promise.resolve([]),
    ]);

    const versionMap = new Map(versions.map((v) => [String(v._id), v]));
    const taskById = new Map(tasks.map((t) => [String(t._id), t]));
    const tasksByExec = groupBy(tasks, (t) => String(t.workflowExecutionId));
    const taskHistoryByTask = groupBy(taskHistories, (h) => String(h.taskId));
    const approvalsByExec = groupBy(approvals, (a) => String(a.workflowExecutionId));
    const approvalActionsByReq = groupBy(approvalActions, (a) => String(a.requestId));

    const analyzedExecutions = executions.map((execution) => {
      const workflow = workflowMap.get(String(execution.workflowId));
      const version = versionMap.get(String(execution.workflowVersionId)) || null;
      const execTasks = tasksByExec.get(String(execution._id)) || [];
      const execApprovals = approvalsByExec.get(String(execution._id)) || [];

      const events = reconstructEvents({
        execution,
        workflow,
        version,
        execTasks,
        taskHistoryByTask,
        execApprovals,
        approvalActionsByReq,
        taskById,
      });

      const conformance = checkExecutionConformance(execution, version, execApprovals);
      const durationMs = validDuration(execution.startedAt || execution.createdAt, execution.completedAt);

      return {
        execution,
        workflow,
        version,
        events,
        conformance,
        durationMs,
        execApprovals,
      };
    });

    return {
      now,
      from,
      to,
      workflows,
      versionMap,
      executions: analyzedExecutions,
      sampleCapped: executions.length === MAX_EXECUTIONS,
    };
  }

  function emptyDataset(now, from, to, workflows = []) {
    return {
      now,
      from,
      to,
      workflows,
      versionMap: new Map(),
      executions: [],
      sampleCapped: false,
    };
  }

  function buildDiscovery(dataset) {
    const nodeStats = new Map();
    const transitionStats = new Map();
    const repeatedActivities = new Map();
    const expectedNodesByVersion = new Map();
    const seenNodesByVersion = new Map();

    for (const item of dataset.executions) {
      const { execution, version, execApprovals } = item;
      const nodeLabelMap = new Map((version?.nodes || []).map((n) => [n.id, n.data?.label || n.type]));

      if (version) {
        const vKey = String(version._id);
        if (!expectedNodesByVersion.has(vKey)) {
          expectedNodesByVersion.set(vKey, { version, nodes: version.nodes || [] });
          seenNodesByVersion.set(vKey, new Set());
        }
      }

      const history = execution.nodeExecutionHistory || [];
      const visitedInExec = new Map();

      for (let i = 0; i < history.length; i += 1) {
        const entry = history[i];
        const label = nodeLabelMap.get(entry.nodeId) || entry.nodeType;
        if (version) seenNodesByVersion.get(String(version._id))?.add(entry.nodeId);

        if (!nodeStats.has(entry.nodeId)) {
          nodeStats.set(entry.nodeId, {
            nodeId: entry.nodeId,
            label,
            nodeType: entry.nodeType,
            executionCount: 0,
            failureCount: 0,
            missingTimestampCount: 0,
            durations: [],
          });
        }
        const stat = nodeStats.get(entry.nodeId);
        stat.executionCount += 1;
        if (entry.status === "failed") stat.failureCount += 1;

        const dur = validDuration(entry.startedAt, entry.completedAt);
        if (dur !== null) {
          stat.durations.push(dur);
        } else {
          stat.missingTimestampCount += 1;
        }

        const visitCount = (visitedInExec.get(entry.nodeId) || 0) + 1;
        visitedInExec.set(entry.nodeId, visitCount);
        if (visitCount > 1 || (entry.attempt || 1) > 1) {
          repeatedActivities.set(entry.nodeId, (repeatedActivities.get(entry.nodeId) || 0) + 1);
        }

        if (i > 0) {
          const prev = history[i - 1];
          const tKey = `${prev.nodeId}→${entry.nodeId}`;
          if (!transitionStats.has(tKey)) {
            transitionStats.set(tKey, {
              id: tKey,
              from: prev.nodeId,
              fromLabel: nodeLabelMap.get(prev.nodeId) || prev.nodeType,
              to: entry.nodeId,
              toLabel: label,
              count: 0,
              durations: [],
              isRepeated: prev.nodeId === entry.nodeId,
              failedCount: 0,
            });
          }
          const tStat = transitionStats.get(tKey);
          tStat.count += 1;
          if (entry.status === "failed") tStat.failedCount += 1;
          const gap = validDuration(prev.completedAt || prev.startedAt, entry.startedAt);
          if (gap !== null) tStat.durations.push(gap);
        }
      }

      for (const approval of execApprovals) {
        if ((approval.revision || 1) > 1 && approval.workflowNodeId) {
          repeatedActivities.set(
            approval.workflowNodeId,
            (repeatedActivities.get(approval.workflowNodeId) || 0) + 1,
          );
        }
      }
    }

    const nodes = [...nodeStats.values()].map((stat) => ({
      nodeId: stat.nodeId,
      label: stat.label,
      nodeType: stat.nodeType,
      executionCount: stat.executionCount,
      failureCount: stat.failureCount,
      missingTimestampCount: stat.missingTimestampCount,
      sampleCount: stat.durations.length,
      averageDurationMs: Math.round(average(stat.durations)),
      medianDurationMs: Math.round(median(stat.durations)),
      minDurationMs: stat.durations.length ? Math.min(...stat.durations) : 0,
      maxDurationMs: stat.durations.length ? Math.max(...stat.durations) : 0,
    }));

    const transitions = [...transitionStats.values()].map((t) => ({
      id: t.id,
      from: t.from,
      fromLabel: t.fromLabel,
      to: t.to,
      toLabel: t.toLabel,
      count: t.count,
      averageDurationMs: Math.round(average(t.durations)),
      isRepeated: t.isRepeated,
      failedCount: t.failedCount,
    }));

    const skippedActivities = [];
    for (const [vKey, { version, nodes: versionNodes }] of expectedNodesByVersion.entries()) {
      const seen = seenNodesByVersion.get(vKey) || new Set();
      for (const n of versionNodes) {
        if (n.type !== "start" && n.type !== "end" && !seen.has(n.id)) {
          skippedActivities.push({
            workflowVersionId: vKey,
            version: version.version,
            nodeId: n.id,
            label: n.data?.label || n.type,
            nodeType: n.type,
          });
        }
      }
    }

    const repeated = [...repeatedActivities.entries()].map(([nodeId, occurrences]) => ({
      nodeId,
      label: nodeStats.get(nodeId)?.label || nodeId,
      occurrences,
    }));

    // Time-period comparison (first half vs second half of selected window)
    const midMs = (dataset.from.getTime() + dataset.to.getTime()) / 2;
    const earlier = dataset.executions.filter((e) => new Date(e.execution.createdAt).getTime() < midMs);
    const recent = dataset.executions.filter((e) => new Date(e.execution.createdAt).getTime() >= midMs);
    const periodComparison = {
      earlierCount: earlier.length,
      recentCount: recent.length,
      earlierAverageDurationMs: Math.round(average(earlier.map((e) => e.durationMs).filter((d) => d !== null))),
      recentAverageDurationMs: Math.round(average(recent.map((e) => e.durationMs).filter((d) => d !== null))),
    };

    return { nodes, transitions, skippedActivities, repeatedActivities: repeated, periodComparison };
  }

  function buildVariants(dataset) {
    const groups = new Map();
    for (const item of dataset.executions) {
      const { execution, workflow, version, conformance, durationMs } = item;
      const nodeLabelMap = new Map((version?.nodes || []).map((n) => [n.id, n.data?.label || n.type]));
      const history = execution.nodeExecutionHistory || [];
      const pathNodes = history.map((entry) => ({
        nodeId: entry.nodeId,
        label: nodeLabelMap.get(entry.nodeId) || entry.nodeType,
        nodeType: entry.nodeType,
      }));
      const signature = pathNodes.length
        ? pathNodes.map((n) => n.nodeId).join("->")
        : "(no-recorded-steps)";
      const groupKey = `${execution.workflowId}:${execution.workflowVersionId}:${signature}`;

      if (!groups.has(groupKey)) {
        groups.set(groupKey, {
          variantId: groupKey,
          workflowId: String(execution.workflowId),
          workflowName: workflow?.name || "Workflow",
          workflowVersionId: String(execution.workflowVersionId),
          version: version?.version || null,
          signature,
          path: pathNodes,
          count: 0,
          completedCount: 0,
          durations: [],
          hasRepeatedSteps: conformance.repeatedActivities.length > 0,
          isConformant: conformance.isConformant,
          sampleExecutionIds: [],
        });
      }
      const group = groups.get(groupKey);
      group.count += 1;
      if (execution.executionStatus === "completed") group.completedCount += 1;
      if (durationMs !== null) group.durations.push(durationMs);
      if (group.sampleExecutionIds.length < 5) group.sampleExecutionIds.push(String(execution._id));
    }

    const total = dataset.executions.length || 1;
    return [...groups.values()]
      .sort((a, b) => b.count - a.count)
      .map((g) => ({
        variantId: g.variantId,
        workflowId: g.workflowId,
        workflowName: g.workflowName,
        workflowVersionId: g.workflowVersionId,
        version: g.version,
        signature: g.signature,
        path: g.path,
        count: g.count,
        sharePercent: Math.round((g.count / total) * 1000) / 10,
        completionRatePercent: Math.round((g.completedCount / g.count) * 1000) / 10,
        averageDurationMs: Math.round(average(g.durations)),
        hasRepeatedSteps: g.hasRepeatedSteps,
        isConformant: g.isConformant,
        sampleExecutionIds: g.sampleExecutionIds,
      }));
  }

  function buildBottlenecks(dataset, discovery) {
    const activityNodes = discovery.nodes.filter((n) => n.nodeType !== "start" && n.nodeType !== "end");
    const baselineCandidates = activityNodes
      .filter((n) => n.sampleCount >= MIN_BOTTLENECK_SAMPLES && n.medianDurationMs > 0)
      .map((n) => n.medianDurationMs);
    const baselineMedianMs = Math.round(median(baselineCandidates));

    const bottlenecks = [];
    for (const node of activityNodes) {
      const affected = dataset.executions.filter((item) =>
        (item.execution.nodeExecutionHistory || []).some((h) => h.nodeId === node.nodeId));
      const evidenceSufficient = node.sampleCount >= MIN_BOTTLENECK_SAMPLES;
      const slowdownFactor = baselineMedianMs > 0 && node.medianDurationMs > 0
        ? Math.round((node.medianDurationMs / baselineMedianMs) * 100) / 100
        : null;

      const isSlow = evidenceSufficient && baselineMedianMs > 0 && node.medianDurationMs >= baselineMedianMs * 1.5;
      const hasRepeatedFailures = node.failureCount >= 2;

      if (isSlow || hasRepeatedFailures) {
        bottlenecks.push({
          nodeId: node.nodeId,
          activity: node.label,
          nodeType: node.nodeType,
          affectedExecutions: affected.length,
          sampleCount: node.sampleCount,
          averageDurationMs: node.averageDurationMs,
          medianDurationMs: node.medianDurationMs,
          minDurationMs: node.minDurationMs,
          maxDurationMs: node.maxDurationMs,
          failureCount: node.failureCount,
          baselineDurationMs: baselineMedianMs,
          slowdownFactor,
          evidenceSufficient,
          supportingExecutionIds: affected.slice(0, 8).map((a) => String(a.execution._id)),
          explanation: isSlow
            ? `Median duration (${node.medianDurationMs}ms across ${node.sampleCount} samples) is ${slowdownFactor}x the activity baseline (${baselineMedianMs}ms).`
            : `${node.failureCount} failed executions recorded at this activity.`,
        });
      }
    }

    return {
      baselineDurationMs: baselineMedianMs,
      minimumSamplesRequired: MIN_BOTTLENECK_SAMPLES,
      bottlenecks: bottlenecks.sort((a, b) => b.medianDurationMs - a.medianDurationMs),
    };
  }

  function buildConformance(dataset) {
    let conformantCount = 0;
    const deviations = [];
    for (const item of dataset.executions) {
      if (item.conformance.isConformant) {
        conformantCount += 1;
      } else {
        deviations.push({
          executionId: String(item.execution._id),
          workflowId: String(item.execution.workflowId),
          workflowName: item.workflow?.name || "Workflow",
          workflowVersionId: String(item.execution.workflowVersionId),
          version: item.version?.version || null,
          executionStatus: item.execution.executionStatus,
          ...item.conformance,
        });
      }
    }
    const total = dataset.executions.length;
    return {
      totalChecked: total,
      conformantCount,
      deviatingCount: total - conformantCount,
      conformanceRatePercent: total ? Math.round((conformantCount / total) * 1000) / 10 : 0,
      deviations: deviations.slice(0, 50),
    };
  }

  function buildRecommendations(dataset, discovery, variants, bottleneckReport, conformance) {
    const recommendations = [];
    if (!dataset.executions.length) return recommendations;

    const approvalNodes = discovery.nodes.filter((n) => n.nodeType === "approval" && n.sampleCount >= MIN_BOTTLENECK_SAMPLES);
    for (const node of approvalNodes) {
      if (bottleneckReport.baselineDurationMs > 0 && node.medianDurationMs >= bottleneckReport.baselineDurationMs * 1.5) {
        const affected = dataset.executions.filter((e) =>
          (e.execution.nodeExecutionHistory || []).some((h) => h.nodeId === node.nodeId));
        recommendations.push({
          id: `approval-wait-${node.nodeId}`,
          category: "approval_delay",
          title: `High waiting time at approval "${node.label}"`,
          finding: `Approval "${node.label}" has a median wait of ${node.medianDurationMs}ms across ${node.sampleCount} completed samples.`,
          detectionLogic: `Median approval duration >= 1.5x overall activity median (${bottleneckReport.baselineDurationMs}ms) with >= ${MIN_BOTTLENECK_SAMPLES} samples.`,
          affectedExecutions: affected.length,
          supportingExecutionIds: affected.slice(0, 5).map((e) => String(e.execution._id)),
          suggestedImprovement: "Review approver assignment coverage or split multi-level approvals into parallel departmental reviewers where policy allows.",
          confidence: node.sampleCount >= 5 ? "high" : "medium",
          limitations: "Reflects recorded timestamps only; does not measure external offline review reasons.",
          requiresHumanApproval: true,
        });
      }
    }

    for (const rep of discovery.repeatedActivities) {
      if (rep.occurrences >= 2) {
        const affected = dataset.executions.filter((e) =>
          e.conformance.repeatedActivities.includes(rep.nodeId));
        recommendations.push({
          id: `repeated-activity-${rep.nodeId}`,
          category: "rework_loop",
          title: `Repeated execution detected at "${rep.label}"`,
          finding: `"${rep.label}" was repeated or returned for changes ${rep.occurrences} times.`,
          detectionLogic: "Counted nodes executed multiple times within a single execution or approvals with revision > 1.",
          affectedExecutions: affected.length,
          supportingExecutionIds: affected.slice(0, 5).map((e) => String(e.execution._id)),
          suggestedImprovement: "Clarify submission requirements or add pre-submission validation before this step to reduce rework.",
          confidence: rep.occurrences >= 4 ? "high" : "medium",
          limitations: "Includes both transient retries and approval change-request loops.",
          requiresHumanApproval: true,
        });
      }
    }

    for (const node of discovery.nodes.filter((n) => n.failureCount >= 2)) {
      const affected = dataset.executions.filter((e) =>
        (e.execution.nodeExecutionHistory || []).some((h) => h.nodeId === node.nodeId && h.status === "failed"));
      recommendations.push({
        id: `failure-hotspot-${node.nodeId}`,
        category: "reliability",
        title: `Repeated failures at "${node.label}"`,
        finding: `${node.failureCount} execution failures occurred at "${node.label}".`,
        detectionLogic: "Nodes with >= 2 recorded failed executions in the selected window.",
        affectedExecutions: affected.length,
        supportingExecutionIds: affected.slice(0, 5).map((e) => String(e.execution._id)),
        suggestedImprovement: "Inspect execution error details and verify assignee/project configuration for this workflow step.",
        confidence: node.failureCount >= 4 ? "high" : "medium",
        limitations: "Covers failures recorded inside workflow execution history.",
        requiresHumanApproval: true,
      });
    }

    const topDeviatingVariant = variants.find((v) => !v.isConformant && v.count >= 2);
    if (topDeviatingVariant) {
      recommendations.push({
        id: `variant-deviation-${topDeviatingVariant.workflowId}`,
        category: "conformance",
        title: `Frequent non-conformant path in "${topDeviatingVariant.workflowName}"`,
        finding: `Observed variation (${topDeviatingVariant.count} runs, ${topDeviatingVariant.sharePercent}% share) deviates from published version ${topDeviatingVariant.version || "—"}.`,
        detectionLogic: `Grouped executions by exact version and path signature; identified non-conformant variant with >= 2 runs.`,
        affectedExecutions: topDeviatingVariant.count,
        supportingExecutionIds: topDeviatingVariant.sampleExecutionIds,
        suggestedImprovement: "Review whether the published workflow definition should be updated via a new draft version and human approval.",
        confidence: topDeviatingVariant.count >= 5 ? "high" : "medium",
        limitations: `Based on ${conformance.totalChecked} executions in the selected window.`,
        requiresHumanApproval: true,
      });
    }

    return recommendations;
  }

  async function overview(tenant, query = {}) {
    const dataset = await loadScopedDataset(tenant, query);
    const discovery = buildDiscovery(dataset);
    const variants = buildVariants(dataset);
    const bottleneckReport = buildBottlenecks(dataset, discovery);
    const conformance = buildConformance(dataset);

    const total = dataset.executions.length;
    const completed = dataset.executions.filter((e) => e.execution.executionStatus === "completed");
    const failed = dataset.executions.filter((e) => e.execution.executionStatus === "failed");
    const inProgress = dataset.executions.filter((e) => ["pending", "running"].includes(e.execution.executionStatus));
    const durations = completed.map((e) => e.durationMs).filter((d) => d !== null);

    const approvalNodes = discovery.nodes.filter((n) => n.nodeType === "approval");
    const approvalDurations = approvalNodes.flatMap((n) => (n.sampleCount > 0 ? [n.averageDurationMs] : []));

    const trendMap = new Map();
    for (const item of completed) {
      const day = new Date(item.execution.completedAt || item.execution.createdAt).toISOString().slice(0, 10);
      if (!trendMap.has(day)) trendMap.set(day, { date: day, completed: 0, durations: [] });
      const bucket = trendMap.get(day);
      bucket.completed += 1;
      if (item.durationMs !== null) bucket.durations.push(item.durationMs);
    }
    const completionTrends = [...trendMap.values()]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((b) => ({
        date: b.date,
        completed: b.completed,
        averageDurationMs: Math.round(average(b.durations)),
      }));

    return {
      generatedAt: dataset.now,
      window: { from: dataset.from, to: dataset.to },
      sample: {
        analyzedExecutions: total,
        completedExecutions: completed.length,
        failedExecutions: failed.length,
        inProgressExecutions: inProgress.length,
        incompleteExecutions: total - completed.length - failed.length,
        completionRatePercent: total ? Math.round((completed.length / total) * 1000) / 10 : 0,
        averageDurationMs: Math.round(average(durations)),
        medianDurationMs: Math.round(median(durations)),
        bottleneckCount: bottleneckReport.bottlenecks.length,
        conformanceRatePercent: conformance.conformanceRatePercent,
        sampleCapped: dataset.sampleCapped,
      },
      topVariant: variants[0] || null,
      slowestActivities: discovery.nodes
        .filter((n) => n.sampleCount > 0)
        .sort((a, b) => b.averageDurationMs - a.averageDurationMs)
        .slice(0, 5),
      approvalWaitSummary: {
        approvalStepCount: approvalNodes.length,
        averageWaitMs: Math.round(average(approvalDurations)),
      },
      completionTrends,
    };
  }

  async function discover(tenant, query = {}) {
    const dataset = await loadScopedDataset(tenant, query);
    const discovery = buildDiscovery(dataset);
    return {
      generatedAt: dataset.now,
      window: { from: dataset.from, to: dataset.to },
      sample: { analyzedExecutions: dataset.executions.length, sampleCapped: dataset.sampleCapped },
      ...discovery,
    };
  }

  async function getVariants(tenant, query = {}) {
    const dataset = await loadScopedDataset(tenant, query);
    const variants = buildVariants(dataset);
    return {
      generatedAt: dataset.now,
      window: { from: dataset.from, to: dataset.to },
      sample: { analyzedExecutions: dataset.executions.length, sampleCapped: dataset.sampleCapped },
      variants,
    };
  }

  async function getBottlenecks(tenant, query = {}) {
    const dataset = await loadScopedDataset(tenant, query);
    const discovery = buildDiscovery(dataset);
    const report = buildBottlenecks(dataset, discovery);
    return {
      generatedAt: dataset.now,
      window: { from: dataset.from, to: dataset.to },
      sample: { analyzedExecutions: dataset.executions.length, sampleCapped: dataset.sampleCapped },
      ...report,
    };
  }

  async function getConformance(tenant, query = {}) {
    const dataset = await loadScopedDataset(tenant, query);
    const conformance = buildConformance(dataset);
    return {
      generatedAt: dataset.now,
      window: { from: dataset.from, to: dataset.to },
      sample: { analyzedExecutions: dataset.executions.length, sampleCapped: dataset.sampleCapped },
      ...conformance,
    };
  }

  async function listExecutions(tenant, query = {}) {
    const { page, limit, skip } = parsePage(query);
    const dataset = await loadScopedDataset(tenant, query);
    const total = dataset.executions.length;
    const paged = dataset.executions.slice(skip, skip + limit).map((item) => ({
      executionId: String(item.execution._id),
      workflowId: String(item.execution.workflowId),
      workflowName: item.workflow?.name || "Workflow",
      workflowVersionId: String(item.execution.workflowVersionId),
      version: item.version?.version || null,
      executionStatus: item.execution.executionStatus,
      startedAt: item.execution.startedAt || item.execution.createdAt,
      completedAt: item.execution.completedAt,
      durationMs: item.durationMs,
      isConformant: item.conformance.isConformant,
      deviationCount: item.conformance.unexpectedActivities.length
        + item.conformance.repeatedActivities.length
        + item.conformance.sequenceDeviations.length
        + item.conformance.expectedNotExecuted.length,
      eventCount: item.events.length,
      events: item.events,
    }));
    return {
      generatedAt: dataset.now,
      window: { from: dataset.from, to: dataset.to },
      ...pageResult(paged, total, page, limit),
    };
  }

  async function getRecommendations(tenant, query = {}) {
    const dataset = await loadScopedDataset(tenant, query);
    const discovery = buildDiscovery(dataset);
    const variants = buildVariants(dataset);
    const bottleneckReport = buildBottlenecks(dataset, discovery);
    const conformance = buildConformance(dataset);
    return {
      generatedAt: dataset.now,
      window: { from: dataset.from, to: dataset.to },
      sample: { analyzedExecutions: dataset.executions.length, sampleCapped: dataset.sampleCapped },
      recommendations: buildRecommendations(dataset, discovery, variants, bottleneckReport, conformance),
    };
  }

  return {
    overview,
    discover,
    variants: getVariants,
    bottlenecks: getBottlenecks,
    conformance: getConformance,
    executions: listExecutions,
    recommendations: getRecommendations,
  };
}

function groupBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

function reconstructEvents({
  execution,
  workflow,
  version,
  execTasks,
  taskHistoryByTask,
  execApprovals,
  approvalActionsByReq,
}) {
  const nodeLabelMap = new Map((version?.nodes || []).map((n) => [n.id, n.data?.label || n.type]));
  const rawEvents = [];

  if (execution.startedAt || execution.createdAt) {
    rawEvents.push({
      organizationId: String(execution.organizationId),
      workflowId: String(execution.workflowId),
      workflowVersionId: String(execution.workflowVersionId),
      executionId: String(execution._id),
      taskId: null,
      eventType: "Workflow Started",
      activityName: workflow?.name || "Workflow",
      departmentId: workflow?.departmentId ? String(workflow.departmentId) : null,
      timestamp: execution.startedAt || execution.createdAt,
      executionStatus: execution.executionStatus,
      derived: false,
      sourceRef: { model: "WorkflowExecution", id: String(execution._id) },
    });
  }

  for (const entry of execution.nodeExecutionHistory || []) {
    const activityName = nodeLabelMap.get(entry.nodeId) || entry.nodeType;
    if (entry.nodeType === "approval" && entry.status === "running") {
      rawEvents.push({
        organizationId: String(execution.organizationId),
        workflowId: String(execution.workflowId),
        workflowVersionId: String(execution.workflowVersionId),
        executionId: String(execution._id),
        taskId: null,
        eventType: "Workflow Paused",
        activityName,
        departmentId: workflow?.departmentId ? String(workflow.departmentId) : null,
        timestamp: entry.startedAt || execution.updatedAt || execution.createdAt,
        executionStatus: entry.status,
        derived: true,
        sourceRef: { model: "WorkflowExecution", id: String(execution._id), nodeId: entry.nodeId },
      });
    } else if (entry.nodeType !== "start" && entry.nodeType !== "end") {
      rawEvents.push({
        organizationId: String(execution.organizationId),
        workflowId: String(execution.workflowId),
        workflowVersionId: String(execution.workflowVersionId),
        executionId: String(execution._id),
        taskId: entry.result?.taskId ? String(entry.result.taskId) : null,
        eventType: entry.status === "failed" ? "Workflow Step Failed" : "Workflow Step Executed",
        activityName,
        departmentId: workflow?.departmentId ? String(workflow.departmentId) : null,
        timestamp: entry.completedAt || entry.startedAt || null,
        executionStatus: entry.status,
        derived: false,
        sourceRef: { model: "WorkflowExecution", id: String(execution._id), nodeId: entry.nodeId },
      });
    }
  }

  for (const task of execTasks) {
    const histories = taskHistoryByTask.get(String(task._id)) || [];
    for (const h of histories) {
      let eventType = "Task Updated";
      if (h.action === "created") eventType = "Task Created";
      else if (h.action === "assignment_changed") eventType = "Task Assigned";
      else if (h.action === "status_changed") {
        const statusChange = (h.changes || []).find((c) => c.field === "status");
        if (statusChange?.to === "in_progress") eventType = "Task Started";
        else if (statusChange?.to === "done") eventType = "Task Completed";
      }
      rawEvents.push({
        organizationId: String(execution.organizationId),
        workflowId: String(execution.workflowId),
        workflowVersionId: String(execution.workflowVersionId),
        executionId: String(execution._id),
        taskId: String(task._id),
        eventType,
        activityName: task.title,
        departmentId: workflow?.departmentId ? String(workflow.departmentId) : null,
        timestamp: h.createdAt,
        executionStatus: task.status,
        derived: false,
        sourceRef: { model: "TaskHistory", id: String(h._id) },
      });
    }
  }

  for (const approval of execApprovals) {
    const actions = approvalActionsByReq.get(String(approval._id)) || [];
    for (const act of actions) {
      const actionMap = {
        submitted: "Approval Submitted",
        approved: "Approval Approved",
        rejected: "Approval Rejected",
        changes_requested: "Approval Returned",
        resubmitted: "Approval Submitted",
        cancelled: "Approval Rejected",
      };
      rawEvents.push({
        organizationId: String(execution.organizationId),
        workflowId: String(execution.workflowId),
        workflowVersionId: String(execution.workflowVersionId),
        executionId: String(execution._id),
        taskId: null,
        eventType: actionMap[act.action] || "Approval Updated",
        activityName: approval.title,
        departmentId: String(approval.departmentId),
        timestamp: act.createdAt,
        executionStatus: approval.status,
        derived: false,
        sourceRef: { model: "ApprovalAction", id: String(act._id) },
      });
    }
  }

  if (execution.completedAt && ["completed", "failed"].includes(execution.executionStatus)) {
    rawEvents.push({
      organizationId: String(execution.organizationId),
      workflowId: String(execution.workflowId),
      workflowVersionId: String(execution.workflowVersionId),
      executionId: String(execution._id),
      taskId: null,
      eventType: execution.executionStatus === "completed" ? "Workflow Completed" : "Workflow Failed",
      activityName: workflow?.name || "Workflow",
      departmentId: workflow?.departmentId ? String(workflow.departmentId) : null,
      timestamp: execution.completedAt,
      executionStatus: execution.executionStatus,
      derived: false,
      sourceRef: { model: "WorkflowExecution", id: String(execution._id) },
    });
  }

  rawEvents.sort((a, b) => {
    const ta = a.timestamp ? new Date(a.timestamp).getTime() : Number.MAX_SAFE_INTEGER;
    const tb = b.timestamp ? new Date(b.timestamp).getTime() : Number.MAX_SAFE_INTEGER;
    return ta - tb;
  });

  return rawEvents.map((ev, index) => ({
    ...ev,
    previousActivity: index > 0 ? rawEvents[index - 1].activityName : null,
    nextActivity: index < rawEvents.length - 1 ? rawEvents[index + 1].activityName : null,
  }));
}

function checkExecutionConformance(execution, version, execApprovals) {
  const unexpectedActivities = [];
  const repeatedActivities = [];
  const sequenceDeviations = [];
  const expectedNotExecuted = [];

  if (!version) {
    return {
      isConformant: execution.executionStatus !== "failed",
      unexpectedActivities,
      repeatedActivities,
      sequenceDeviations,
      expectedNotExecuted,
      workflowFailed: execution.executionStatus === "failed",
    };
  }

  const versionNodes = new Map((version.nodes || []).map((n) => [n.id, n]));
  const validEdges = new Set((version.edges || []).map((e) => `${e.source}->${e.target}`));
  const history = execution.nodeExecutionHistory || [];
  const seenCounts = new Map();

  for (let i = 0; i < history.length; i += 1) {
    const entry = history[i];
    if (!versionNodes.has(entry.nodeId)) {
      unexpectedActivities.push(entry.nodeId);
    }
    const count = (seenCounts.get(entry.nodeId) || 0) + 1;
    seenCounts.set(entry.nodeId, count);
    if ((count > 1 || (entry.attempt || 1) > 1) && !repeatedActivities.includes(entry.nodeId)) {
      repeatedActivities.push(entry.nodeId);
    }
    if (i > 0) {
      const prev = history[i - 1];
      if (!validEdges.has(`${prev.nodeId}->${entry.nodeId}`)) {
        sequenceDeviations.push({ from: prev.nodeId, to: entry.nodeId });
      }
    }
  }

  for (const approval of execApprovals) {
    if ((approval.revision || 1) > 1 && approval.workflowNodeId && !repeatedActivities.includes(approval.workflowNodeId)) {
      repeatedActivities.push(approval.workflowNodeId);
    }
  }

  if (execution.executionStatus === "completed") {
    const hasBranch = (version.nodes || []).some((n) => n.type === "condition");
    if (!hasBranch) {
      for (const [nodeId, node] of versionNodes.entries()) {
        if (node.type !== "start" && node.type !== "end" && !seenCounts.has(nodeId)) {
          expectedNotExecuted.push(nodeId);
        }
      }
    }
  }

  const workflowFailed = execution.executionStatus === "failed";
  const isConformant = !workflowFailed
    && unexpectedActivities.length === 0
    && repeatedActivities.length === 0
    && sequenceDeviations.length === 0
    && expectedNotExecuted.length === 0;

  return {
    isConformant,
    unexpectedActivities,
    repeatedActivities,
    sequenceDeviations,
    expectedNotExecuted,
    workflowFailed,
  };
}
