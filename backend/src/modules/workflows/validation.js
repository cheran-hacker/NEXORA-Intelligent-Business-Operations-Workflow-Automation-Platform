const NODE_TYPES = new Set(["start", "task", "approval", "condition", "end"]);
const TASK_PRIORITIES = new Set(["low", "medium", "high", "urgent"]);
const CONDITION_OPERATORS = new Set(["equals", "not_equals", "greater_than", "less_than"]);
const OBJECT_ID = /^[a-f\d]{24}$/i;
const NODE_ID = /^[A-Za-z0-9_-]{1,80}$/;
const SAFE_PATH = /^input(?:\.[A-Za-z0-9_-]{1,64}){1,8}$/;
const MAX_NODES = 100;
const MAX_EDGES = 300;
const MAX_CONTEXT_BYTES = 16_384;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isScalar(value) {
  return value === null || ["string", "number", "boolean"].includes(typeof value);
}

function addError(errors, code, message, nodeId = null, field = null) {
  errors.push({ code, message, nodeId, field });
}

function rejectUnknownKeys(value, allowed, errors, nodeId, field) {
  if (!isRecord(value)) return;
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      addError(errors, "UNSUPPORTED_WORKFLOW_FIELD", "Workflow configuration contains an unsupported field.", nodeId, field ? `${field}.${key}` : key);
    }
  }
}

function validateAssignment(assignment, errors, nodeId, field) {
  if (!isRecord(assignment) || !["member", "role"].includes(assignment.type)) {
    addError(errors, "INVALID_ASSIGNMENT", "Choose an organization member or role for this step.", nodeId, field);
    return;
  }
  const id = assignment.type === "member" ? assignment.membershipId : assignment.roleId;
  rejectUnknownKeys(assignment, assignment.type === "member" ? ["type", "membershipId"] : ["type", "roleId"], errors, nodeId, field);
  if (typeof id !== "string" || !OBJECT_ID.test(id)) {
    addError(errors, "INVALID_ASSIGNMENT_REFERENCE", "The assignment must reference a valid organization record.", nodeId, field);
  }
}

export function validateWorkflowGraph(nodes, edges) {
  const errors = [];
  if (!Array.isArray(nodes) || nodes.length === 0 || nodes.length > MAX_NODES) {
    addError(errors, "INVALID_NODE_COUNT", `A workflow must contain between 1 and ${MAX_NODES} nodes.`, null, "nodes");
    return { valid: false, errors };
  }
  if (!Array.isArray(edges) || edges.length > MAX_EDGES) {
    addError(errors, "INVALID_EDGE_COUNT", `A workflow can contain at most ${MAX_EDGES} connections.`, null, "edges");
    return { valid: false, errors };
  }

  const nodesById = new Map();
  for (const node of nodes) {
    if (!isRecord(node) || typeof node.id !== "string" || !NODE_ID.test(node.id)) {
      addError(errors, "INVALID_NODE_ID", "Each node needs a unique ID containing only letters, numbers, underscores, or hyphens.", null, "id");
      continue;
    }
    if (nodesById.has(node.id)) {
      addError(errors, "DUPLICATE_NODE_ID", "Node IDs must be unique.", node.id, "id");
      continue;
    }
    nodesById.set(node.id, node);
    rejectUnknownKeys(node, ["id", "type", "position", "data"], errors, node.id, null);
    if (!NODE_TYPES.has(node.type)) addError(errors, "UNSUPPORTED_NODE_TYPE", "This workflow node type is not supported.", node.id, "type");
    rejectUnknownKeys(node.position, ["x", "y"], errors, node.id, "position");
    if (!isRecord(node.position) || !Number.isFinite(node.position.x) || !Number.isFinite(node.position.y)) {
      addError(errors, "INVALID_NODE_POSITION", "Node position must contain finite x and y coordinates.", node.id, "position");
    }
    if (isRecord(node.position) && (Math.abs(node.position.x) > 100_000 || Math.abs(node.position.y) > 100_000)) {
      addError(errors, "INVALID_NODE_POSITION", "Node position is outside the supported canvas range.", node.id, "position");
    }
    rejectUnknownKeys(node.data, ["label", "config"], errors, node.id, "data");
    if (!isRecord(node.data) || typeof node.data.label !== "string" || !node.data.label.trim() || node.data.label.length > 120) {
      addError(errors, "INVALID_NODE_LABEL", "Each node needs a label of 1 to 120 characters.", node.id, "data.label");
    }
    const config = node.data?.config;
    const configKeys = node.type === "task"
      ? ["title", "description", "projectId", "assignment", "priority", "dueDate"]
      : node.type === "approval"
        ? ["title", "description", "approver"]
            .concat(["approverLevels"])
        : node.type === "condition"
          ? ["field", "operator", "value"]
          : [];
    rejectUnknownKeys(config, configKeys, errors, node.id, "data.config");
    if (node.type === "task") {
      if (!isRecord(config) || typeof config.title !== "string" || config.title.trim().length < 2 || config.title.length > 180) {
        addError(errors, "INVALID_TASK_CONFIG", "Task nodes need a task title between 2 and 180 characters.", node.id, "data.config.title");
      }
      if (!isRecord(config) || typeof config.projectId !== "string" || !OBJECT_ID.test(config.projectId)) {
        addError(errors, "INVALID_TASK_PROJECT", "Choose a valid project in the workflow department.", node.id, "data.config.projectId");
      }
      if (config?.description != null && (typeof config.description !== "string" || config.description.length > 3000)) {
        addError(errors, "INVALID_TASK_DESCRIPTION", "Task descriptions cannot exceed 3000 characters.", node.id, "data.config.description");
      }
      if (config?.priority != null && !TASK_PRIORITIES.has(config.priority)) {
        addError(errors, "INVALID_TASK_PRIORITY", "Task priority is invalid.", node.id, "data.config.priority");
      }
      if (config?.dueDate != null && config.dueDate !== ""
        && (typeof config.dueDate !== "string" || Number.isNaN(Date.parse(config.dueDate)))) {
        addError(errors, "INVALID_TASK_DUE_DATE", "Task due date must be a valid date.", node.id, "data.config.dueDate");
      }
      if (config) validateAssignment(config.assignment, errors, node.id, "data.config.assignment");
    }
    if (node.type === "approval") {
      if (!isRecord(config) || typeof config.title !== "string" || config.title.trim().length < 2 || config.title.length > 180) {
        addError(errors, "INVALID_APPROVAL_CONFIG", "Approval nodes need a title between 2 and 180 characters.", node.id, "data.config.title");
      }
      if (config?.description != null && (typeof config.description !== "string" || config.description.length > 3000)) {
        addError(errors, "INVALID_APPROVAL_DESCRIPTION", "Approval descriptions cannot exceed 3000 characters.", node.id, "data.config.description");
      }
      if (config?.approverLevels != null) {
        if (!Array.isArray(config.approverLevels) || config.approverLevels.length < 1 || config.approverLevels.length > 5) {
          addError(errors, "INVALID_APPROVER_LEVELS", "Approval nodes support one to five sequential approver levels.", node.id, "data.config.approverLevels");
        } else {
          config.approverLevels.forEach((assignment, index) =>
            validateAssignment(assignment, errors, node.id, `data.config.approverLevels.${index}`));
        }
      } else if (config) validateAssignment(config.approver, errors, node.id, "data.config.approver");
    }
    if (node.type === "condition") {
      if (!isRecord(config) || typeof config.field !== "string" || !SAFE_PATH.test(config.field)) {
        addError(errors, "INVALID_CONDITION_FIELD", "Conditions may read only a safe input.* context field.", node.id, "data.config.field");
      }
      if (typeof config?.field === "string" && config.field.split(".").some((part) => ["__proto__", "prototype", "constructor"].includes(part))) {
        addError(errors, "INVALID_CONDITION_FIELD", "Condition paths cannot reference prototype properties.", node.id, "data.config.field");
      }
      if (!isRecord(config) || !CONDITION_OPERATORS.has(config.operator)) {
        addError(errors, "INVALID_CONDITION_OPERATOR", "Choose a supported condition operator.", node.id, "data.config.operator");
      }
      if (!isRecord(config) || !isScalar(config.value)) {
        addError(errors, "INVALID_CONDITION_VALUE", "Condition values must be a string, number, boolean, or null.", node.id, "data.config.value");
      }
      if (["greater_than", "less_than"].includes(config?.operator) && typeof config.value !== "number") {
        addError(errors, "INVALID_COMPARISON_VALUE", "Greater-than and less-than conditions require a numeric comparison value.", node.id, "data.config.value");
      }
    }
  }

  const startNodes = [...nodesById.values()].filter((node) => node.type === "start");
  const endNodes = [...nodesById.values()].filter((node) => node.type === "end");
  if (startNodes.length !== 1) addError(errors, "INVALID_START_COUNT", "A workflow must contain exactly one Start node.", null, "nodes");
  if (endNodes.length < 1) addError(errors, "MISSING_END_NODE", "A workflow must contain at least one End node.", null, "nodes");

  const incoming = new Map([...nodesById.keys()].map((id) => [id, []]));
  const outgoing = new Map([...nodesById.keys()].map((id) => [id, []]));
  const edgeIds = new Set();
  const connections = new Set();
  for (const edge of edges) {
    if (!isRecord(edge) || typeof edge.id !== "string" || !NODE_ID.test(edge.id) || edgeIds.has(edge.id)) {
      addError(errors, "INVALID_EDGE_ID", "Each connection needs a unique valid ID.", null, "edges");
      continue;
    }
    edgeIds.add(edge.id);
    rejectUnknownKeys(edge, ["id", "source", "sourceHandle", "target", "targetHandle", "type"], errors, null, "edges");
    if (edge.type != null && !["default", "smoothstep"].includes(edge.type)) {
      addError(errors, "UNSUPPORTED_EDGE_TYPE", "This connection type is not supported.", null, "edges.type");
    }
    const source = nodesById.get(edge.source);
    const target = nodesById.get(edge.target);
    if (!source || !target) {
      addError(errors, "UNKNOWN_EDGE_NODE", "Connections must reference existing nodes.", null, "edges");
      continue;
    }
    if (edge.source === edge.target) {
      addError(errors, "SELF_CONNECTION", "A node cannot connect to itself.", edge.source, "edges");
      continue;
    }
    if (edge.targetHandle !== "in") addError(errors, "INVALID_TARGET_HANDLE", "Connections must use the node input handle.", target.id, "edges.targetHandle");
    const expectedHandle = source.type === "condition" ? ["true", "false"].includes(edge.sourceHandle) : edge.sourceHandle === "out";
    if (!expectedHandle) addError(errors, "INVALID_SOURCE_HANDLE", "Connection output does not match the source node type.", source.id, "edges.sourceHandle");
    const connectionKey = `${edge.source}:${edge.sourceHandle || ""}:${edge.target}`;
    if (connections.has(connectionKey)) addError(errors, "DUPLICATE_CONNECTION", "Duplicate node connections are not allowed.", source.id, "edges");
    connections.add(connectionKey);
    outgoing.get(source.id).push(edge);
    incoming.get(target.id).push(edge);
  }

  for (const node of nodesById.values()) {
    const inEdges = incoming.get(node.id);
    const outEdges = outgoing.get(node.id);
    if (node.type === "start" && inEdges.length) addError(errors, "START_HAS_INPUT", "The Start node cannot have incoming connections.", node.id, "edges");
    if (node.type === "start" && outEdges.length !== 1) addError(errors, "INVALID_START_OUTPUT", "The Start node must connect to exactly one next node.", node.id, "edges");
    if (node.type === "end" && outEdges.length) addError(errors, "END_HAS_OUTPUT", "End nodes cannot have outgoing connections.", node.id, "edges");
    if (["task", "approval"].includes(node.type) && outEdges.length !== 1) addError(errors, "INVALID_NODE_OUTPUT", "This node must connect to exactly one next node.", node.id, "edges");
    if (node.type === "condition") {
      const handles = new Set(outEdges.map((edge) => edge.sourceHandle));
      if (outEdges.length !== 2 || handles.size !== 2 || !handles.has("true") || !handles.has("false")) {
        addError(errors, "INVALID_CONDITION_PATHS", "Condition nodes need exactly one true and one false path.", node.id, "edges");
      }
    }
  }

  if (startNodes.length === 1 && nodesById.has(startNodes[0].id)) {
    const visited = new Set();
    const queue = [startNodes[0].id];
    while (queue.length) {
      const current = queue.shift();
      if (visited.has(current)) continue;
      visited.add(current);
      for (const edge of outgoing.get(current) || []) queue.push(edge.target);
    }
    for (const id of nodesById.keys()) {
      if (!visited.has(id)) addError(errors, "UNREACHABLE_NODE", "Every node must be reachable from the Start node.", id, "edges");
    }

    const indegree = new Map([...nodesById.keys()].map((id) => [id, incoming.get(id).length]));
    const topological = [...indegree].filter(([, count]) => count === 0).map(([id]) => id);
    let visitedCount = 0;
    while (topological.length) {
      const current = topological.shift();
      visitedCount += 1;
      for (const edge of outgoing.get(current) || []) {
        const remaining = indegree.get(edge.target) - 1;
        indegree.set(edge.target, remaining);
        if (remaining === 0) topological.push(edge.target);
      }
    }
    if (visitedCount !== nodesById.size) addError(errors, "WORKFLOW_CYCLE", "Workflow graphs must be acyclic; remove connections that create a loop.");

    const canReachEnd = new Set(endNodes.map((node) => node.id));
    let changed = true;
    while (changed) {
      changed = false;
      for (const [id, nodeEdges] of outgoing) {
        if (!canReachEnd.has(id) && nodeEdges.some((edge) => canReachEnd.has(edge.target))) {
          canReachEnd.add(id);
          changed = true;
        }
      }
    }
    for (const id of nodesById.keys()) {
      if (!canReachEnd.has(id)) addError(errors, "NO_END_PATH", "Every node must have a path to an End node.", id, "edges");
    }
  }

  return { valid: errors.length === 0, errors };
}

function inspectContext(value, depth = 0) {
  if (depth > 6) throw new TypeError("Workflow input context is nested too deeply.");
  if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
    if (typeof value === "number" && !Number.isFinite(value)) throw new TypeError("Workflow input numbers must be finite.");
    if (typeof value === "string" && value.length > 2000) throw new TypeError("Workflow input strings cannot exceed 2000 characters.");
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 100) throw new TypeError("Workflow input arrays cannot contain more than 100 values.");
    value.forEach((item) => inspectContext(item, depth + 1));
    return;
  }
  if (!isRecord(value)) throw new TypeError("Workflow input context must contain JSON data only.");
  for (const [key, nested] of Object.entries(value)) {
    if (["__proto__", "prototype", "constructor"].includes(key) || key.length > 64) {
      throw new TypeError("Workflow input context contains an unsupported field name.");
    }
    inspectContext(nested, depth + 1);
  }
}

export function validateExecutionContext(value) {
  if (value == null) return {};
  if (!isRecord(value)) throw new TypeError("Workflow context must be a JSON object.");
  inspectContext(value);
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > MAX_CONTEXT_BYTES) {
    throw new TypeError("Workflow context cannot exceed 16 KB.");
  }
  return value;
}

export function evaluateCondition(config, context) {
  const path = config.field.split(".").slice(1);
  let actual = context;
  for (const segment of path) {
    if (!isRecord(actual) || !Object.hasOwn(actual, segment)) {
      throw new TypeError(`Workflow input field "${config.field}" is missing.`);
    }
    actual = actual[segment];
  }
  if (!isScalar(actual)) throw new TypeError(`Workflow input field "${config.field}" must be a scalar value.`);
  switch (config.operator) {
    case "equals": return actual === config.value;
    case "not_equals": return actual !== config.value;
    case "greater_than":
      if (typeof actual !== "number" || typeof config.value !== "number") throw new TypeError("Greater-than conditions require numeric input values.");
      return actual > config.value;
    case "less_than":
      if (typeof actual !== "number" || typeof config.value !== "number") throw new TypeError("Less-than conditions require numeric input values.");
      return actual < config.value;
    default: throw new TypeError("Workflow condition operator is unsupported.");
  }
}

export function getOutgoingEdges(edges, nodeId) {
  return edges.filter((edge) => edge.source === nodeId);
}
