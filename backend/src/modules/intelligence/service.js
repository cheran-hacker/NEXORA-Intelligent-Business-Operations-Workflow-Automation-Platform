import { hasPermission } from "../auth/permissions.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const EVIDENCE_LIMIT = 12;

function sum(groups, key) {
  return groups.reduce((total, item) => total + (item[key] || 0), 0);
}

async function readRows(query, { sort, limit, select } = {}) {
  let result = query;
  if (sort) result = result.sort(sort);
  if (limit) result = result.limit(limit);
  if (select) result = result.select(select);
  return result.lean();
}

function departmentId(value) {
  return String(value?._id || value);
}

export function createIntelligenceService({ models, clock = () => new Date() }) {
  async function overview(tenant) {
    const now = clock();
    const staleBefore = new Date(now.getTime() - 7 * DAY_MS);
    const failureWindowStart = new Date(now.getTime() - 30 * DAY_MS);
    const assignedDepartmentIds = tenant.membership.departmentIds || [];
    const isOrganizationAdmin = hasPermission(tenant.role, "organization:manage");
    const departmentFilter = {
      organizationId: tenant.organizationId,
      ...(isOrganizationAdmin ? {} : { _id: { $in: assignedDepartmentIds } }),
    };
    const workflowFilter = {
      organizationId: tenant.organizationId,
      ...(isOrganizationAdmin ? {} : { departmentId: { $in: assignedDepartmentIds } }),
    };
    const taskFilter = {
      organizationId: tenant.organizationId,
      deletedAt: null,
      ...(isOrganizationAdmin ? {} : { departmentId: { $in: assignedDepartmentIds } }),
    };
    if (!hasPermission(tenant.role, "projects:manage")) {
      taskFilter.assignedToMembershipId = tenant.membership._id;
    }

    const approvalFilter = {
      organizationId: tenant.organizationId,
      departmentId: { $in: assignedDepartmentIds },
      status: "pending",
    };
    if (isOrganizationAdmin) delete approvalFilter.departmentId;
    else if (!hasPermission(tenant.role, "approvals:manage")) {
      approvalFilter.$or = [
        { requesterMembershipId: tenant.membership._id },
        { activeApproverMembershipIds: tenant.membership._id },
      ];
    }

    const departmentsPromise = readRows(models.Department.find(departmentFilter), {
      select: "_id name code",
    });
    const taskSummaryPromise = models.Task.aggregate([
      { $match: taskFilter },
      {
        $group: {
          _id: "$departmentId",
          openTasks: { $sum: { $cond: [{ $ne: ["$status", "done"] }, 1, 0] } },
          overdueTasks: {
            $sum: {
              $cond: [{
                $and: [
                  { $ne: ["$status", "done"] },
                  { $ne: ["$dueDate", null] },
                  { $lt: ["$dueDate", now] },
                ],
              }, 1, 0],
            },
          },
          staleTasks: {
            $sum: {
              $cond: [{
                $and: [
                  { $ne: ["$status", "done"] },
                  { $lt: ["$updatedAt", staleBefore] },
                ],
              }, 1, 0],
            },
          },
          unassignedTasks: {
            $sum: {
              $cond: [{
                $and: [
                  { $ne: ["$status", "done"] },
                  { $eq: ["$assignedToMembershipId", null] },
                ],
              }, 1, 0],
            },
          },
        },
      },
    ]);
    const taskWorkloadPromise = hasPermission(tenant.role, "members:manage")
      ? models.Task.aggregate([
        { $match: { ...taskFilter, status: { $ne: "done" }, assignedToMembershipId: { $ne: null } } },
        {
          $group: {
            _id: { departmentId: "$departmentId", membershipId: "$assignedToMembershipId" },
            openTasks: { $sum: 1 },
            overdueTasks: {
              $sum: { $cond: [{ $and: [{ $ne: ["$dueDate", null] }, { $lt: ["$dueDate", now] }] }, 1, 0] },
            },
            staleTasks: { $sum: { $cond: [{ $lt: ["$updatedAt", staleBefore] }, 1, 0] } },
          },
        },
      ])
      : Promise.resolve([]);

    const departmentRows = await departmentsPromise;
    const visibleDepartmentIds = departmentRows.map((item) => item._id);
    const allowedApprovalFilter = visibleDepartmentIds.length
      ? approvalFilter
      : { organizationId: tenant.organizationId, departmentId: { $in: [] }, status: "pending" };
    const automationFilter = {
      organizationId: tenant.organizationId,
      departmentId: { $in: visibleDepartmentIds },
      executionStatus: "failed",
      createdAt: { $gte: failureWindowStart },
    };
    const workflows = hasPermission(tenant.role, "workflows:read")
      ? await readRows(models.Workflow.find(workflowFilter), { select: "_id departmentId name" })
      : [];
    const workflowIds = workflows.map((workflow) => workflow._id);
    const workflowFailureFilter = {
      organizationId: tenant.organizationId,
      workflowId: { $in: workflowIds },
      executionStatus: "failed",
      createdAt: { $gte: failureWindowStart },
    };

    const [taskSummary, approvalSummary, taskWorkload, overdueTaskEvidence, staleTaskEvidence, unassignedTaskEvidence, approvalEvidence, automationSummary, automationEvidence, workflowSummary, workflowEvidence] = await Promise.all([
      taskSummaryPromise,
      models.ApprovalRequest.aggregate([
        { $match: allowedApprovalFilter },
        { $group: { _id: "$departmentId", pendingApprovals: { $sum: 1 }, oldestPendingAt: { $min: "$createdAt" } } },
      ]),
      taskWorkloadPromise,
      readRows(models.Task.find({
        ...taskFilter,
        status: { $ne: "done" },
        dueDate: { $lt: now },
      }), { sort: { dueDate: 1 }, limit: EVIDENCE_LIMIT, select: "_id departmentId title status priority dueDate updatedAt" }),
      readRows(models.Task.find({
        ...taskFilter,
        status: { $ne: "done" },
        updatedAt: { $lt: staleBefore },
      }), { sort: { updatedAt: 1 }, limit: EVIDENCE_LIMIT, select: "_id departmentId title status priority dueDate updatedAt" }),
      hasPermission(tenant.role, "projects:manage")
        ? readRows(models.Task.find({
          ...taskFilter,
          status: { $ne: "done" },
          assignedToMembershipId: null,
        }), { sort: { createdAt: 1 }, limit: EVIDENCE_LIMIT, select: "_id departmentId title status priority dueDate updatedAt assignedToMembershipId" })
        : Promise.resolve([]),
      readRows(models.ApprovalRequest.find(allowedApprovalFilter), {
        sort: { createdAt: 1 },
        limit: EVIDENCE_LIMIT,
        select: "_id departmentId title createdAt updatedAt",
      }),
      hasPermission(tenant.role, "automations:manage")
        ? models.AutomationLog.aggregate([
          { $match: automationFilter },
          { $group: { _id: "$departmentId", failedRuns: { $sum: 1 } } },
        ])
        : Promise.resolve([]),
      hasPermission(tenant.role, "automations:manage")
        ? readRows(models.AutomationLog.find(automationFilter), {
          sort: { createdAt: -1 },
          limit: EVIDENCE_LIMIT,
          select: "_id departmentId ruleId triggerEvent resourceType resourceId errorDetails createdAt",
        })
        : Promise.resolve([]),
      workflowIds.length
        ? models.WorkflowExecution.aggregate([
          { $match: workflowFailureFilter },
          { $group: { _id: "$workflowId", failedRuns: { $sum: 1 } } },
        ])
        : Promise.resolve([]),
      workflowIds.length
        ? readRows(models.WorkflowExecution.find(workflowFailureFilter), {
          sort: { createdAt: -1 },
          limit: EVIDENCE_LIMIT,
          select: "_id workflowId currentNodeId errorDetails createdAt",
        })
        : Promise.resolve([]),
    ]);

    const departmentNames = new Map(departmentRows.map((item) => [String(item._id), item.name]));
    const taskGroups = new Map(taskSummary.map((item) => [String(item._id), item]));
    const approvalGroups = new Map(approvalSummary.map((item) => [String(item._id), item]));
    const automationGroups = new Map(automationSummary.map((item) => [String(item._id), item]));
    const workflowNames = new Map(workflows.map((item) => [String(item._id), item]));
    const workflowGroupsByDepartment = new Map();
    for (const item of workflowSummary) {
      const workflow = workflowNames.get(String(item._id));
      if (!workflow) continue;
      const key = String(workflow.departmentId);
      workflowGroupsByDepartment.set(key, (workflowGroupsByDepartment.get(key) || 0) + item.failedRuns);
    }
    const departments = departmentRows.map((department) => {
      const id = String(department._id);
      const taskGroup = taskGroups.get(id) || {};
      const approvalGroup = approvalGroups.get(id) || {};
      return {
        id,
        name: department.name,
        openTasks: taskGroup.openTasks || 0,
        overdueTasks: taskGroup.overdueTasks || 0,
        staleTasks: taskGroup.staleTasks || 0,
        unassignedTasks: taskGroup.unassignedTasks || 0,
        pendingApprovals: approvalGroup.pendingApprovals || 0,
        failedWorkflowRuns: workflowGroupsByDepartment.get(id) || 0,
        failedAutomationRuns: automationGroups.get(id)?.failedRuns || 0,
      };
    });

    let workforce = [];
    if (taskWorkload.length) {
      const membershipIds = [...new Set(taskWorkload.map((item) => String(item._id.membershipId)))];
      const members = await readRows(models.Membership.find({
        organizationId: tenant.organizationId,
        status: "active",
        _id: { $in: membershipIds },
      }).populate({ path: "userId", select: "displayName" }), { select: "_id userId departmentIds" });
      const memberNames = new Map(members.map((member) => [String(member._id), member.userId?.displayName || "Active member"]));
      workforce = taskWorkload
        .filter((item) => memberNames.has(String(item._id.membershipId)) && departmentNames.has(String(item._id.departmentId)))
        .map((item) => ({
          membershipId: String(item._id.membershipId),
          name: memberNames.get(String(item._id.membershipId)),
          departmentId: String(item._id.departmentId),
          departmentName: departmentNames.get(String(item._id.departmentId)),
          openTasks: item.openTasks,
          overdueTasks: item.overdueTasks,
          staleTasks: item.staleTasks,
        }))
        .sort((left, right) => right.openTasks - left.openTasks || left.name.localeCompare(right.name));
    }

    const mapTaskEvidence = (item) => ({
      id: String(item._id),
      departmentId: String(item.departmentId),
      departmentName: departmentNames.get(String(item.departmentId)) || "Department",
      title: item.title,
      status: item.status,
      priority: item.priority,
      dueDate: item.dueDate,
      updatedAt: item.updatedAt,
    });
    const evidenceApprovals = approvalEvidence.map((item) => ({
      id: String(item._id),
      departmentId: String(item.departmentId),
      departmentName: departmentNames.get(String(item.departmentId)) || "Department",
      title: item.title,
      createdAt: item.createdAt,
    }));
    const evidenceAutomations = automationEvidence.map((item) => ({
      id: String(item._id),
      departmentId: String(item.departmentId),
      departmentName: departmentNames.get(String(item.departmentId)) || "Department",
      title: `${item.triggerEvent} automation`,
      detail: item.errorDetails || "The automation run failed.",
      createdAt: item.createdAt,
    }));
    const evidenceWorkflows = workflowEvidence.map((item) => {
      const workflow = workflowNames.get(String(item.workflowId));
      return {
        id: String(item._id),
        departmentId: String(workflow?.departmentId),
        departmentName: departmentNames.get(String(workflow?.departmentId)) || "Department",
        title: workflow?.name || "Workflow execution",
        detail: item.errorDetails?.message || "The workflow execution failed.",
        currentNodeId: item.currentNodeId,
        createdAt: item.createdAt,
      };
    });

    const taskCounts = {
      openTasks: sum(taskSummary, "openTasks"),
      overdueTasks: sum(taskSummary, "overdueTasks"),
      staleTasks: sum(taskSummary, "staleTasks"),
      unassignedTasks: sum(taskSummary, "unassignedTasks"),
    };
    const pendingApprovals = sum(approvalSummary, "pendingApprovals");
    const failedWorkflowRuns = sum(workflowSummary, "failedRuns");
    const failedAutomationRuns = sum(automationSummary, "failedRuns");
    const findings = [];
    function addFinding({ id, type, severity, title, description, count, evidence, recommendation, href }) {
      if (!count) return;
      findings.push({
        id, type, severity, title, description, count,
        evidence: evidence.slice(0, EVIDENCE_LIMIT),
        recommendation,
        href,
      });
    }

    addFinding({
      id: "overdue-tasks", type: "friction", severity: taskCounts.overdueTasks >= 5 ? "high" : "medium",
      title: "Open tasks are past due",
      description: "Tasks with a due date before the analysis time and a status other than done.",
      count: taskCounts.overdueTasks,
      evidence: overdueTaskEvidence.map((item) => ({ ...mapTaskEvidence(item), resourceType: "task" })),
      recommendation: "Review these tasks and update their priority, due date, or owner based on current commitments.",
      href: "/tasks",
    });
    addFinding({
      id: "stale-tasks", type: "friction", severity: taskCounts.staleTasks >= 5 ? "high" : "medium",
      title: "Open tasks have not changed recently",
      description: "Tasks with no update in the last seven days; this is a review signal, not a measured SLA breach.",
      count: taskCounts.staleTasks,
      evidence: staleTaskEvidence.map((item) => ({ ...mapTaskEvidence(item), resourceType: "task" })),
      recommendation: "Check whether these tasks are blocked, awaiting input, or no longer active.",
      href: "/tasks",
    });
    addFinding({
      id: "unassigned-tasks", type: "friction", severity: "medium",
      title: "Open tasks have no assignee",
      description: "Open tasks whose assignee reference is empty.",
      count: taskCounts.unassignedTasks,
      evidence: unassignedTaskEvidence.map((item) => ({ ...mapTaskEvidence(item), resourceType: "task" })),
      recommendation: "Assign an accountable team member or close tasks that are no longer needed.",
      href: "/tasks",
    });
    addFinding({
      id: "pending-approvals", type: "queue", severity: "low",
      title: "Approval requests are pending",
      description: "Current pending requests visible to your membership; no turnaround target is configured.",
      count: pendingApprovals,
      evidence: evidenceApprovals.map((item) => ({ ...item, resourceType: "approval" })),
      recommendation: "Review the approval queue and follow up with the current approvers.",
      href: "/approvals",
    });
    addFinding({
      id: "failed-workflows", type: "reliability", severity: "high",
      title: "Workflow executions failed",
      description: "Failed executions created in the last 30 days.",
      count: failedWorkflowRuns,
      evidence: evidenceWorkflows.map((item) => ({ ...item, resourceType: "workflow_execution" })),
      recommendation: "Inspect failed node details and retry only after the underlying issue is addressed.",
      href: "/workflows",
    });
    addFinding({
      id: "failed-automations", type: "reliability", severity: "medium",
      title: "Automation runs failed",
      description: "Failed automation runs created in the last 30 days.",
      count: failedAutomationRuns,
      evidence: evidenceAutomations.map((item) => ({ ...item, resourceType: "automation_log" })),
      recommendation: "Review the saved failure details and rule configuration before retrying.",
      href: "/automations",
    });

    return {
      generatedAt: now,
      analysisWindows: { staleTaskDays: 7, failedRunDays: 30 },
      summary: { ...taskCounts, pendingApprovals, failedWorkflowRuns, failedAutomationRuns },
      departments,
      workforce,
      workforceAvailable: hasPermission(tenant.role, "members:manage"),
      workflowFailuresAvailable: hasPermission(tenant.role, "workflows:read"),
      automationFailuresAvailable: hasPermission(tenant.role, "automations:manage"),
      findings,
    };
  }

  async function report(tenant) {
    const data = await overview(tenant);
    const summary = {
      ...data.summary,
      failedWorkflowRuns: data.workflowFailuresAvailable ? data.summary.failedWorkflowRuns : null,
      failedAutomationRuns: data.automationFailuresAvailable ? data.summary.failedAutomationRuns : null,
    };
    const departments = data.departments.map((department) => ({
      ...department,
      failedWorkflowRuns: data.workflowFailuresAvailable ? department.failedWorkflowRuns : null,
      failedAutomationRuns: data.automationFailuresAvailable ? department.failedAutomationRuns : null,
    }));
    return {
      generatedAt: data.generatedAt,
      basis: "current_snapshot",
      summary,
      departments,
      workforce: data.workforce,
      workforceAvailable: data.workforceAvailable,
      workflowFailuresAvailable: data.workflowFailuresAvailable,
      automationFailuresAvailable: data.automationFailuresAvailable,
      findings: data.findings,
    };
  }

  async function answer(tenant, question) {
    const normalized = question.trim().toLowerCase();
    const data = await overview(tenant);
    const byId = new Map(data.findings.map((finding) => [finding.id, finding]));
    const response = (answerText, evidence = []) => ({
      answer: answerText,
      evidence: evidence.map((finding) => ({
        findingId: finding.id,
        title: finding.title,
        count: finding.count,
        href: finding.href,
        records: finding.evidence.slice(0, 5).map(({ id, title, resourceType, createdAt, dueDate }) => ({
          id, title, resourceType, createdAt, dueDate,
        })),
      })),
      generatedAt: data.generatedAt,
      source: "operational_records",
    });

    if (/\b(recommend|should i|what should|next step|review)\b/.test(normalized)) {
      const findings = data.findings.slice(0, 3);
      return response(
        findings.length
          ? `I found ${data.findings.length} evidence-backed signal${data.findings.length === 1 ? "" : "s"}. Review the listed records and their suggested next steps.`
          : "There are no current evidence-backed signals in the records you can access.",
        findings,
      );
    }
    if (/\b(overdue|past due|late task)\b/.test(normalized)) {
      const count = data.summary.overdueTasks;
      return response(
        `There ${count === 1 ? "is" : "are"} ${count} open task${count === 1 ? "" : "s"} past due in your authorized scope.`,
        byId.has("overdue-tasks") ? [byId.get("overdue-tasks")] : [],
      );
    }
    if (/\b(approval|approvals|pending decision)\b/.test(normalized)) {
      const count = data.summary.pendingApprovals;
      return response(
        `There ${count === 1 ? "is" : "are"} ${count} pending approval${count === 1 ? "" : "s"} visible to your membership.`,
        byId.has("pending-approvals") ? [byId.get("pending-approvals")] : [],
      );
    }
    if (/\b(workload|assigned|team member)\b/.test(normalized)) {
      if (!data.workforceAvailable) {
        return response("Team workload details are not available for your role. You can still ask about your visible task counts.");
      }
      const members = data.workforce.slice(0, 5);
      const detail = members.length
        ? members.map((member) => `${member.name}: ${member.openTasks} open task${member.openTasks === 1 ? "" : "s"}`).join("; ")
        : "No assigned open tasks were found.";
      return response(`Current assigned workload: ${detail}`, []);
    }
    if (/\b(automation|workflow|failed|failure|failures)\b/.test(normalized)) {
      const automationOnly = /\bautomation\b/.test(normalized) && !/\bworkflow\b/.test(normalized);
      const workflowOnly = /\bworkflow\b/.test(normalized) && !/\bautomation\b/.test(normalized);
      const canSeeAutomation = hasPermission(tenant.role, "automations:manage");
      const canSeeWorkflow = hasPermission(tenant.role, "workflows:read");
      const requestedAutomation = automationOnly || (!automationOnly && !workflowOnly);
      const requestedWorkflow = workflowOnly || (!automationOnly && !workflowOnly);
      const visibleAutomation = requestedAutomation && canSeeAutomation;
      const visibleWorkflow = requestedWorkflow && canSeeWorkflow;
      if (!visibleAutomation && !visibleWorkflow) {
        return response("Failure details for that category are not available to your role.");
      }
      const count = automationOnly
        ? data.summary.failedAutomationRuns
        : workflowOnly ? data.summary.failedWorkflowRuns
          : (visibleAutomation ? data.summary.failedAutomationRuns : 0) + (visibleWorkflow ? data.summary.failedWorkflowRuns : 0);
      const category = automationOnly ? "automation" : workflowOnly ? "workflow"
        : visibleAutomation && visibleWorkflow ? "workflow or automation"
          : visibleWorkflow ? "workflow" : "automation";
      const findings = [
        visibleWorkflow ? byId.get("failed-workflows") : null,
        visibleAutomation ? byId.get("failed-automations") : null,
      ].filter(Boolean);
      const restricted = requestedAutomation && !canSeeAutomation || requestedWorkflow && !canSeeWorkflow;
      return response(
        `${count} failed ${category} run${count === 1 ? "" : "s"} were recorded in the last 30 days in your authorized scope.${restricted ? " Some category details are restricted by your role." : ""}`,
        findings,
      );
    }
    if (/\b(open task|open tasks|tasks)\b/.test(normalized)) {
      const count = data.summary.openTasks;
      return response(`There ${count === 1 ? "is" : "are"} ${count} open task${count === 1 ? "" : "s"} in your authorized scope.`);
    }
    return response("Supported topics include open or overdue tasks, pending approvals, workload access, failed runs, and evidence-backed review suggestions.");
  }

  return { overview, report, answer };
}
