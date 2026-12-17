import mongoose from "mongoose";
import { HttpError } from "../../middleware/errors.js";
import { hasPermission } from "../auth/permissions.js";

const LIMITS = Object.freeze({
  departments: 100,
  projects: 150,
  tasks: 300,
  workflows: 100,
  executions: 150,
  approvals: 150,
  rules: 100,
  memberships: 150,
});

const VALID_ENTITY_TYPES = new Set([
  "organization",
  "department",
  "member",
  "project",
  "task",
  "workflow",
  "execution",
  "approval",
]);

const MAX_TRAVERSAL_DEPTH = 20;

function nodeKey(type, id) {
  return `${type}:${String(id)}`;
}

function assertGraphAccess(tenant) {
  if (!hasPermission(tenant?.role, "intelligence:read")) {
    throw new HttpError(403, "FORBIDDEN", "You do not have permission to view the dependency graph.");
  }
}

export function createDependencyGraphService({ models, clock = () => new Date() }) {
  async function loadGraphData(tenant, query = {}) {
    assertGraphAccess(tenant);
    const now = clock();

    if (query.departmentId && !mongoose.isValidObjectId(query.departmentId)) {
      throw new HttpError(400, "INVALID_FILTER", "Department filter ID is invalid.");
    }

    const requestedTypes = query.entityTypes
      ? String(query.entityTypes).split(",").map((t) => t.trim()).filter(Boolean)
      : [];
    for (const t of requestedTypes) {
      if (!VALID_ENTITY_TYPES.has(t)) {
        throw new HttpError(400, "INVALID_FILTER", `Unsupported entity type filter: ${t}`);
      }
    }

    const isOrgAdmin = hasPermission(tenant.role, "organization:manage");
    const canViewMembers = hasPermission(tenant.role, "members:manage");
    const assignedDepts = (tenant.membership?.departmentIds || []).map(String);

    let allowedDeptFilter = {};
    if (!isOrgAdmin) {
      if (query.departmentId && !assignedDepts.includes(String(query.departmentId))) {
        return emptyGraphResponse(now, tenant);
      }
      allowedDeptFilter = { _id: query.departmentId ? query.departmentId : { $in: assignedDepts } };
    } else if (query.departmentId) {
      allowedDeptFilter = { _id: query.departmentId };
    }

    const departments = await models.Department.find({
      organizationId: tenant.organizationId,
      ...allowedDeptFilter,
    }).select("_id name code parentDepartmentId managerMembershipId").limit(LIMITS.departments).lean();

    const deptIds = departments.map((d) => d._id);
    const deptScope = deptIds.length ? { $in: deptIds } : { $in: [] };

    const [projects, tasks, workflows, approvals, rules, memberships] = await Promise.all([
      models.Project
        ? models.Project.find({
          organizationId: tenant.organizationId,
          departmentId: deptScope,
          archivedAt: null,
        }).select("_id name departmentId status dueDate").limit(LIMITS.projects).lean()
        : Promise.resolve([]),
      models.Task
        ? models.Task.find({
          organizationId: tenant.organizationId,
          departmentId: deptScope,
          deletedAt: null,
        }).select("_id title projectId departmentId assignedToMembershipId dependsOnTaskIds workflowExecutionId status priority dueDate createdAt completedAt")
          .limit(LIMITS.tasks).lean()
        : Promise.resolve([]),
      models.Workflow
        ? models.Workflow.find({
          organizationId: tenant.organizationId,
          departmentId: deptScope,
          archivedAt: null,
        }).select("_id name departmentId status").limit(LIMITS.workflows).lean()
        : Promise.resolve([]),
      models.ApprovalRequest
        ? models.ApprovalRequest.find({
          organizationId: tenant.organizationId,
          departmentId: deptScope,
        }).select("_id title departmentId workflowExecutionId status activeApproverMembershipIds").limit(LIMITS.approvals).lean()
        : Promise.resolve([]),
      models.AutomationRule
        ? models.AutomationRule.find({
          organizationId: tenant.organizationId,
          departmentId: deptScope,
          enabled: true,
        }).select("_id name departmentId triggerEvent actions").limit(LIMITS.rules).lean()
        : Promise.resolve([]),
      canViewMembers && models.Membership
        ? models.Membership.find({
          organizationId: tenant.organizationId,
          departmentIds: deptScope,
          status: "active",
        }).populate({ path: "userId", select: "displayName" })
          .select("_id userId departmentIds").limit(LIMITS.memberships).lean()
        : Promise.resolve([]),
    ]);

    const workflowIds = workflows.map((w) => w._id);
    const executions = workflowIds.length && models.WorkflowExecution
      ? await models.WorkflowExecution.find({
        organizationId: tenant.organizationId,
        workflowId: { $in: workflowIds },
      }).sort({ createdAt: -1 }).select("_id workflowId executionStatus startedAt completedAt triggeredByMembershipId").limit(LIMITS.executions).lean()
      : [];

    const nodes = new Map();
    const edges = [];
    const edgeKeys = new Set();

    const addNode = (node) => {
      if (!nodes.has(node.id)) nodes.set(node.id, node);
    };
    const addEdge = ({ source, target, type, label, persisted = true, derived = false }) => {
      if (!nodes.has(source) || !nodes.has(target) || source === target) return;
      const key = `${source}->${target}:${type}`;
      if (edgeKeys.has(key)) return;
      edgeKeys.add(key);
      edges.push({ id: key, source, target, type, label, persisted, derived });
    };

    const orgIdStr = String(tenant.organizationId);
    const orgNodeId = nodeKey("organization", orgIdStr);
    addNode({
      id: orgNodeId,
      entityId: orgIdStr,
      entityType: "organization",
      label: tenant.organization?.name || "Organization",
      departmentId: null,
      status: "active",
      meta: { type: tenant.organization?.type || "company" },
    });

    for (const dept of departments) {
      const id = nodeKey("department", dept._id);
      addNode({
        id,
        entityId: String(dept._id),
        entityType: "department",
        label: dept.name,
        departmentId: String(dept._id),
        status: "active",
        meta: { code: dept.code },
      });
      addEdge({ source: id, target: orgNodeId, type: "BELONGS_TO", label: "BELONGS_TO", persisted: true });
    }
    for (const dept of departments) {
      if (dept.parentDepartmentId) {
        addEdge({
          source: nodeKey("department", dept._id),
          target: nodeKey("department", dept.parentDepartmentId),
          type: "BELONGS_TO",
          label: "BELONGS_TO",
          persisted: true,
        });
      }
    }

    if (canViewMembers) {
      for (const m of memberships) {
        const id = nodeKey("member", m._id);
        addNode({
          id,
          entityId: String(m._id),
          entityType: "member",
          label: m.userId?.displayName || "Member",
          departmentId: m.departmentIds?.[0] ? String(m.departmentIds[0]) : null,
          status: "active",
          meta: {},
        });
        for (const dId of m.departmentIds || []) {
          addEdge({ source: id, target: nodeKey("department", dId), type: "BELONGS_TO", label: "BELONGS_TO", persisted: true });
        }
      }
    }

    for (const proj of projects) {
      const id = nodeKey("project", proj._id);
      addNode({
        id,
        entityId: String(proj._id),
        entityType: "project",
        label: proj.name,
        departmentId: String(proj.departmentId),
        status: proj.status,
        meta: { dueDate: proj.dueDate },
      });
      addEdge({ source: nodeKey("department", proj.departmentId), target: id, type: "CONTAINS", label: "CONTAINS", persisted: true });
    }

    const taskMap = new Map(tasks.map((t) => [String(t._id), t]));
    for (const task of tasks) {
      const id = nodeKey("task", task._id);
      addNode({
        id,
        entityId: String(task._id),
        entityType: "task",
        label: task.title,
        departmentId: String(task.departmentId),
        status: task.status,
        meta: {
          priority: task.priority,
          dueDate: task.dueDate,
          createdAt: task.createdAt,
          completedAt: task.completedAt,
          isBlocked: task.status === "blocked",
        },
      });
      addEdge({ source: nodeKey("project", task.projectId), target: id, type: "CONTAINS", label: "CONTAINS", persisted: true });
      if (canViewMembers && task.assignedToMembershipId) {
        addEdge({
          source: id,
          target: nodeKey("member", task.assignedToMembershipId),
          type: "ASSIGNED_TO",
          label: "ASSIGNED_TO",
          persisted: true,
        });
      }
    }

    // Explicit task dependencies: task dependsOn blocker -> blocker blocks/feeds task (source=blocker, target=task)
    // Edge direction represents dependency flow: upstream blocker -> downstream dependent task
    const blockedTasks = [];
    for (const task of tasks) {
      const targetId = nodeKey("task", task._id);
      let blockedByUpstream = false;
      const blockers = [];
      for (const depId of task.dependsOnTaskIds || []) {
        const dep = taskMap.get(String(depId));
        if (!dep) continue;
        addEdge({
          source: nodeKey("task", dep._id),
          target: targetId,
          type: "DEPENDS_ON",
          label: "DEPENDS_ON",
          persisted: true,
        });
        if (dep.status !== "done" && task.status !== "done") {
          blockedByUpstream = true;
          blockers.push({ id: String(dep._id), title: dep.title, status: dep.status });
        }
      }
      if (task.status === "blocked" || blockedByUpstream) {
        const node = nodes.get(targetId);
        if (node) node.meta.isBlocked = true;
        blockedTasks.push({
          taskId: String(task._id),
          nodeId: targetId,
          title: task.title,
          status: task.status,
          departmentId: String(task.departmentId),
          reason: task.status === "blocked" ? "Marked blocked" : "Waiting on incomplete dependency",
          blockers,
        });
      }
    }

    for (const wf of workflows) {
      const id = nodeKey("workflow", wf._id);
      addNode({
        id,
        entityId: String(wf._id),
        entityType: "workflow",
        label: wf.name,
        departmentId: String(wf.departmentId),
        status: wf.status,
        meta: {},
      });
      addEdge({ source: nodeKey("department", wf.departmentId), target: id, type: "CONTAINS", label: "CONTAINS", persisted: true });
    }

    const wfDeptMap = new Map(workflows.map((w) => [String(w._id), String(w.departmentId)]));
    for (const exec of executions) {
      const id = nodeKey("execution", exec._id);
      addNode({
        id,
        entityId: String(exec._id),
        entityType: "execution",
        label: `Run ${String(exec._id).slice(-6)}`,
        departmentId: wfDeptMap.get(String(exec.workflowId)) || null,
        status: exec.executionStatus,
        meta: { startedAt: exec.startedAt, completedAt: exec.completedAt },
      });
      addEdge({
        source: nodeKey("workflow", exec.workflowId),
        target: id,
        type: "EXECUTES",
        label: "EXECUTES",
        persisted: true,
      });
    }

    for (const task of tasks) {
      if (task.workflowExecutionId) {
        addEdge({
          source: nodeKey("execution", task.workflowExecutionId),
          target: nodeKey("task", task._id),
          type: "TRIGGERS",
          label: "TRIGGERS",
          persisted: true,
        });
      }
    }

    for (const app of approvals) {
      const id = nodeKey("approval", app._id);
      addNode({
        id,
        entityId: String(app._id),
        entityType: "approval",
        label: app.title,
        departmentId: String(app.departmentId),
        status: app.status,
        meta: {},
      });
      if (app.workflowExecutionId) {
        addEdge({
          source: nodeKey("execution", app.workflowExecutionId),
          target: id,
          type: "REQUIRES_APPROVAL",
          label: "REQUIRES_APPROVAL",
          persisted: true,
        });
      } else {
        addEdge({
          source: nodeKey("department", app.departmentId),
          target: id,
          type: "CONTAINS",
          label: "CONTAINS",
          persisted: true,
        });
      }
    }

    for (const rule of rules) {
      for (const action of rule.actions || []) {
        if (action.type === "start_workflow" && action.config?.workflowId) {
          addEdge({
            source: nodeKey("department", rule.departmentId),
            target: nodeKey("workflow", action.config.workflowId),
            type: "TRIGGERS",
            label: `TRIGGERS (${rule.triggerEvent})`,
            persisted: false,
            derived: true,
          });
        }
      }
    }

    const crossDepartmentEdges = edges.filter((e) => {
      const s = nodes.get(e.source);
      const t = nodes.get(e.target);
      return s?.departmentId && t?.departmentId && s.departmentId !== t.departmentId;
    });

    const circularDependencies = detectDependencyCycles(tasks);
    const criticalPath = estimateCriticalPath(tasks, circularDependencies.length > 0);

    let filteredNodes = [...nodes.values()];
    if (requestedTypes.length) {
      const allow = new Set(requestedTypes);
      filteredNodes = filteredNodes.filter((n) => allow.has(n.entityType));
    }
    if (query.search) {
      const term = String(query.search).trim().toLowerCase().slice(0, 100);
      if (term) {
        filteredNodes = filteredNodes.filter((n) => n.label.toLowerCase().includes(term));
      }
    }
    const visibleIds = new Set(filteredNodes.map((n) => n.id));
    const filteredEdges = edges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target));

    return {
      generatedAt: now,
      nodes: filteredNodes,
      edges: filteredEdges,
      allNodes: nodes,
      allEdges: edges,
      summary: {
        nodeCount: filteredNodes.length,
        edgeCount: filteredEdges.length,
        blockedTaskCount: blockedTasks.length,
        circularDependencyCount: circularDependencies.length,
        crossDepartmentCount: crossDepartmentEdges.length,
        explicitTaskDependencyCount: edges.filter((e) => e.type === "DEPENDS_ON").length,
      },
      blockedTasks,
      circularDependencies,
      crossDepartmentEdges,
      criticalPath,
    };
  }

  function emptyGraphResponse(now) {
    return {
      generatedAt: now,
      nodes: [],
      edges: [],
      allNodes: new Map(),
      allEdges: [],
      summary: {
        nodeCount: 0,
        edgeCount: 0,
        blockedTaskCount: 0,
        circularDependencyCount: 0,
        crossDepartmentCount: 0,
        explicitTaskDependencyCount: 0,
      },
      blockedTasks: [],
      circularDependencies: [],
      crossDepartmentEdges: [],
      criticalPath: { available: false, reason: "No dependency data in scope." },
    };
  }

  async function graph(tenant, query = {}) {
    const data = await loadGraphData(tenant, query);
    return {
      generatedAt: data.generatedAt,
      nodes: data.nodes,
      edges: data.edges,
      summary: data.summary,
      blockedTasks: data.blockedTasks,
      circularDependencies: data.circularDependencies,
      crossDepartmentEdges: data.crossDepartmentEdges,
      criticalPath: data.criticalPath,
    };
  }

  async function impact(tenant, targetNodeId) {
    if (typeof targetNodeId !== "string" || !targetNodeId.includes(":")) {
      throw new HttpError(400, "INVALID_NODE_ID", "Provide a valid entity node identifier.");
    }
    const data = await loadGraphData(tenant, {});
    const targetNode = data.allNodes.get(targetNodeId);
    if (!targetNode) {
      throw new HttpError(404, "NODE_NOT_FOUND", "Entity not found in your authorized scope.");
    }

    const upstream = traverseBfs(targetNodeId, data.allEdges, "upstream");
    const downstream = traverseBfs(targetNodeId, data.allEdges, "downstream");

    const downstreamNodes = downstream.visited.map((id) => data.allNodes.get(id)).filter(Boolean);
    const upstreamNodes = upstream.visited.map((id) => data.allNodes.get(id)).filter(Boolean);

    const dependentTasks = downstreamNodes.filter((n) => n.entityType === "task");
    const downstreamProjects = downstreamNodes.filter((n) => n.entityType === "project");
    const affectedWorkflows = downstreamNodes.filter((n) => n.entityType === "workflow");
    const relatedApprovals = downstreamNodes.filter((n) => n.entityType === "approval");
    const affectedDepartmentIds = [...new Set(
      [targetNode, ...downstreamNodes].map((n) => n.departmentId).filter(Boolean),
    )];

    const explanation = downstreamNodes.length
      ? `${targetNode.label} has ${downstreamNodes.length} downstream connected entit${downstreamNodes.length === 1 ? "y" : "ies"} (${dependentTasks.length} dependent task${dependentTasks.length === 1 ? "" : "s"}, ${relatedApprovals.length} approval${relatedApprovals.length === 1 ? "" : "s"}) across ${affectedDepartmentIds.length} department${affectedDepartmentIds.length === 1 ? "" : "s"}.`
      : `${targetNode.label} has no recorded downstream dependencies.`;

    return {
      generatedAt: data.generatedAt,
      node: targetNode,
      upstream: upstreamNodes,
      downstream: downstreamNodes,
      impact: {
        dependentTasks,
        downstreamProjects,
        affectedWorkflows,
        relatedApprovals,
        affectedDepartmentIds,
        explanation,
      },
    };
  }

  return { graph, impact };
}

function traverseBfs(startId, edges, direction) {
  const visited = [];
  const seen = new Set([startId]);
  let frontier = [startId];
  let depth = 0;

  while (frontier.length && depth < MAX_TRAVERSAL_DEPTH) {
    const next = [];
    for (const current of frontier) {
      for (const edge of edges) {
        const neighbor = direction === "downstream"
          ? (edge.source === current ? edge.target : null)
          : (edge.target === current ? edge.source : null);
        if (neighbor && !seen.has(neighbor)) {
          seen.add(neighbor);
          visited.push(neighbor);
          next.push(neighbor);
        }
      }
    }
    frontier = next;
    depth += 1;
  }
  return { visited };
}

function detectDependencyCycles(tasks) {
  const adj = new Map(tasks.map((t) => [String(t._id), (t.dependsOnTaskIds || []).map(String)]));
  const state = new Map(); // 0=unvisited, 1=visiting, 2=done
  const cycles = [];

  for (const startId of adj.keys()) {
    if (state.get(startId) === 2) continue;
    const stack = [{ id: startId, idx: 0 }];
    const path = [startId];
    state.set(startId, 1);

    while (stack.length) {
      const top = stack[stack.length - 1];
      const neighbors = adj.get(top.id) || [];
      if (top.idx < neighbors.length) {
        const nextId = neighbors[top.idx];
        top.idx += 1;
        if (!adj.has(nextId)) continue;
        if (state.get(nextId) === 1) {
          const cycleStart = path.indexOf(nextId);
          cycles.push(path.slice(cycleStart).concat(nextId));
        } else if (!state.get(nextId)) {
          state.set(nextId, 1);
          path.push(nextId);
          stack.push({ id: nextId, idx: 0 });
        }
      } else {
        state.set(top.id, 2);
        path.pop();
        stack.pop();
      }
    }
  }
  return cycles;
}

function estimateCriticalPath(tasks, hasCycle) {
  if (hasCycle) {
    return { available: false, reason: "Critical path cannot be computed while circular task dependencies exist." };
  }
  const withDeps = tasks.filter((t) => (t.dependsOnTaskIds || []).length > 0);
  if (!withDeps.length) {
    return { available: false, reason: "Insufficient explicit task dependency chains." };
  }

  const taskMap = new Map(tasks.map((t) => [String(t._id), t]));
  const durationOf = (t) => {
    if (t.createdAt && (t.completedAt || t.dueDate)) {
      const ms = new Date(t.completedAt || t.dueDate).getTime() - new Date(t.createdAt).getTime();
      if (Number.isFinite(ms) && ms > 0) return ms;
    }
    return null;
  };

  const memo = new Map();
  const dfs = (id) => {
    if (memo.has(id)) return memo.get(id);
    const task = taskMap.get(id);
    if (!task) return { valid: false, totalMs: 0, path: [] };
    const ownMs = durationOf(task);
    if (ownMs === null) return { valid: false, totalMs: 0, path: [] };

    let bestUpstream = { valid: true, totalMs: 0, path: [] };
    for (const depId of task.dependsOnTaskIds || []) {
      const up = dfs(String(depId));
      if (!up.valid) return { valid: false, totalMs: 0, path: [] };
      if (up.totalMs > bestUpstream.totalMs) bestUpstream = up;
    }
    const result = {
      valid: true,
      totalMs: bestUpstream.totalMs + ownMs,
      path: [...bestUpstream.path, { taskId: id, title: task.title, durationMs: ownMs }],
    };
    memo.set(id, result);
    return result;
  };

  let best = null;
  for (const t of withDeps) {
    const res = dfs(String(t._id));
    if (res.valid && (!best || res.totalMs > best.totalMs)) {
      best = res;
    }
  }
  if (!best) {
    return { available: false, reason: "Insufficient task duration timestamps along dependency chains." };
  }
  return { available: true, totalDurationMs: best.totalMs, path: best.path };
}
