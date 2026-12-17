import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addEdge,
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Activity, ArrowLeft, Check, CircleAlert, CirclePlus, GitBranch, LoaderCircle, Maximize, Save, Send, Trash2 } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { peopleApi, projectApi, roleApi } from "../operations/operationsApi.js";
import { getWorkflowValidationErrors, workflowApi } from "./workflowsApi.js";

const NODE_TYPES = [
  { type: "start", label: "Start", description: "Entry point" },
  { type: "task", label: "Task", description: "Create a task" },
  { type: "approval", label: "Approval", description: "Pause for sequential approval" },
  { type: "condition", label: "Condition", description: "Branch on workflow input" },
  { type: "end", label: "End", description: "Complete execution" },
];

let nodeFallbackId = 0;
function createId(prefix) {
  return globalThis.crypto?.randomUUID?.() || `${prefix}-${Date.now()}-${nodeFallbackId += 1}`;
}

function initialNode(type, position = { x: 120, y: 120 }) {
  const config = type === "task"
    ? { title: "", description: "", projectId: "", assignment: { type: "member", membershipId: "" }, priority: "medium", dueDate: "" }
    : type === "approval"
      ? { title: "", description: "", approverLevels: [{ type: "member", membershipId: "" }] }
      : type === "condition"
        ? { field: "input.approved", operator: "equals", value: true }
        : {};
  const label = NODE_TYPES.find((item) => item.type === type)?.label || type;
  return { id: createId(type), type, position, data: { label, config } };
}

function serializableGraph(nodes, edges) {
  return {
    nodes: nodes.map((node) => ({
      id: node.id,
      type: node.type,
      position: { x: node.position.x, y: node.position.y },
      data: { label: node.data.label, config: node.data.config || {} },
    })),
    edges: edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      sourceHandle: edge.sourceHandle,
      target: edge.target,
      targetHandle: edge.targetHandle,
      ...(edge.type ? { type: edge.type } : {}),
    })),
  };
}

function StepNode({ data, selected, kind }) {
  const active = data.executionState === "running";
  const complete = data.executionState === "completed";
  const failed = data.executionState === "failed";
  return <div className={`workflow-node ${kind}${selected ? " selected" : ""}${active ? " execution-current" : ""}${complete ? " execution-complete" : ""}${failed ? " execution-failed" : ""}`}>
    {kind !== "start" && <Handle type="target" id="in" position={Position.Left} />}
    <span className="workflow-node-type">{kind}</span>
    <strong>{data.label || NODE_TYPES.find((item) => item.type === kind)?.label}</strong>
    {kind === "condition" && <span className="workflow-node-hint">True / False paths</span>}
    {kind === "approval" && <span className="workflow-node-hint">{data.executionState === "pending" ? "Waiting for decision" : "Sequential approval"}</span>}
    {kind !== "end" && kind !== "condition" && <Handle type="source" id="out" position={Position.Right} />}
    {kind === "condition" && <>
      <Handle type="source" id="true" position={Position.Right} style={{ top: "38%" }} />
      <Handle type="source" id="false" position={Position.Right} style={{ top: "72%" }} />
    </>}
    {kind === "condition" && <div className="condition-handle-labels"><span>True</span><span>False</span></div>}
  </div>;
}

const nodeTypes = {
  start: (props) => <StepNode {...props} kind="start" />,
  task: (props) => <StepNode {...props} kind="task" />,
  approval: (props) => <StepNode {...props} kind="approval" />,
  condition: (props) => <StepNode {...props} kind="condition" />,
  end: (props) => <StepNode {...props} kind="end" />,
};

function AssignmentFields({ value, members, roles, onChange, label, permission }) {
  const requiredPermission = permission === "approval" ? "approvals:decide" : "tasks:read";
  const assignedRoles = roles.filter((role) => role.permissions?.includes(requiredPermission));
  const selectedId = value.type === "member" ? value.membershipId : value.roleId;
  return <div className="workflow-assignment">
    <label className="field-label" htmlFor={`${label}-type`}>{label} type</label>
    <select id={`${label}-type`} value={value.type} onChange={(event) => {
      const type = event.target.value;
      onChange(type === "member" ? { type, membershipId: "" } : { type, roleId: "" });
    }}>
      <option value="member">Organization member</option><option value="role">Authorized role</option>
    </select>
    <label className="field-label" htmlFor={`${label}-target`}>{value.type === "member" ? "Member" : "Role"}</label>
    <select id={`${label}-target`} required value={selectedId || ""} onChange={(event) => onChange({
      type: value.type,
      [value.type === "member" ? "membershipId" : "roleId"]: event.target.value,
    })}>
      <option value="">Choose {value.type === "member" ? "member" : "role"}</option>
      {value.type === "member"
        ? members.filter((member) => member.status === "active").map((member) =>
          <option value={member._id} key={member._id}>{member.userId?.displayName || member.userId?.email}</option>)
        : assignedRoles.map((role) => <option value={role._id} key={role._id}>{role.name}</option>)}
    </select>
  </div>;
}

function NodeConfiguration({ node, projects, members, roles, onChange, onDelete }) {
  if (!node) return <div className="workflow-config-empty"><GitBranch size={20} /><strong>Select a node</strong><span>Choose a step on the canvas to configure its properties.</span></div>;
  const config = node.data.config || {};
  const setData = (key, value) => onChange({ ...node, data: { ...node.data, [key]: value } });
  const setConfig = (key, value) => setData("config", { ...config, [key]: value });
  const setAssignment = (field, value) => setConfig(field, value);

  return <div className="workflow-node-config">
    <div className="workflow-config-heading"><div><span className={`workflow-node-dot ${node.type}`} /><strong>{node.type} settings</strong></div><button className="icon-button danger-action" type="button" aria-label="Delete selected node" onClick={onDelete}><Trash2 size={14} /></button></div>
    <label className="field-label" htmlFor="workflow-node-label">Canvas label</label>
    <input id="workflow-node-label" maxLength={120} value={node.data.label || ""} onChange={(event) => setData("label", event.target.value)} />
    {node.type === "task" && <>
      <label className="field-label" htmlFor="workflow-task-title">Task title</label>
      <input id="workflow-task-title" minLength={2} maxLength={180} value={config.title || ""} onChange={(event) => setConfig("title", event.target.value)} />
      <label className="field-label" htmlFor="workflow-task-description">Description</label>
      <textarea id="workflow-task-description" rows={3} maxLength={3000} value={config.description || ""} onChange={(event) => setConfig("description", event.target.value)} />
      <label className="field-label" htmlFor="workflow-task-project">Project</label>
      <select id="workflow-task-project" required value={config.projectId || ""} onChange={(event) => setConfig("projectId", event.target.value)}>
        <option value="">Choose an authorized project</option>
        {projects.filter((project) => project.archivedAt == null).map((project) =>
          <option value={project._id} key={project._id}>{project.name} · {project.departmentId?.name}</option>)}
      </select>
      <AssignmentFields value={config.assignment || { type: "member" }} members={members} roles={roles} label="Task assignee" onChange={(value) => setAssignment("assignment", value)} />
      <label className="field-label" htmlFor="workflow-task-priority">Priority</label>
      <select id="workflow-task-priority" value={config.priority || "medium"} onChange={(event) => setConfig("priority", event.target.value)}>
        {["low", "medium", "high", "urgent"].map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
      <label className="field-label" htmlFor="workflow-task-due-date">Optional due date</label>
      <input id="workflow-task-due-date" type="date" value={config.dueDate || ""} onChange={(event) => setConfig("dueDate", event.target.value)} />
    </>}
    {node.type === "approval" && <>
      <label className="field-label" htmlFor="workflow-approval-title">Approval title</label>
      <input id="workflow-approval-title" minLength={2} maxLength={180} value={config.title || ""} onChange={(event) => setConfig("title", event.target.value)} />
      <label className="field-label" htmlFor="workflow-approval-description">Description</label>
      <textarea id="workflow-approval-description" rows={3} maxLength={3000} value={config.description || ""} onChange={(event) => setConfig("description", event.target.value)} />
      {(config.approverLevels || [config.approver || { type: "member", membershipId: "" }]).map((approver, index) =>
        <div className="workflow-approval-level" key={`approval-level-${index}`}>
          <div className="approval-level-heading"><strong>Sequential level {index + 1}</strong>
            {index > 0 && <button className="button button-outline" type="button" onClick={() =>
              setConfig("approverLevels", config.approverLevels.filter((_, levelIndex) => levelIndex !== index))}>Remove</button>}
          </div>
          <AssignmentFields value={approver} members={members} roles={roles} label={`Approver level ${index + 1}`} permission="approval" onChange={(value) =>
            setConfig("approverLevels", (config.approverLevels || [config.approver]).map((item, levelIndex) => levelIndex === index ? value : item))} />
        </div>)}
      {(config.approverLevels || [config.approver]).length < 5
        && <button className="button button-outline" type="button" onClick={() =>
          setConfig("approverLevels", [...(config.approverLevels || [config.approver]), { type: "member", membershipId: "" }])}>
          Add approval level
        </button>}
      <p className="field-hint">The workflow pauses at this node and resumes only after all sequential levels approve.</p>
    </>}
    {node.type === "condition" && <>
      <label className="field-label" htmlFor="workflow-condition-field">Input field path</label>
      <input id="workflow-condition-field" value={config.field || ""} onChange={(event) => setConfig("field", event.target.value)} placeholder="input.amount" />
      <label className="field-label" htmlFor="workflow-condition-operator">Operator</label>
      <select id="workflow-condition-operator" value={config.operator || "equals"} onChange={(event) => setConfig("operator", event.target.value)}>
        <option value="equals">Equals</option><option value="not_equals">Does not equal</option><option value="greater_than">Greater than</option><option value="less_than">Less than</option>
      </select>
      <label className="field-label" htmlFor="workflow-condition-value">Compare value</label>
      <input id="workflow-condition-value" type={["greater_than", "less_than"].includes(config.operator) ? "number" : "text"} value={config.value ?? ""} onChange={(event) => {
        const value = ["greater_than", "less_than"].includes(config.operator) ? Number(event.target.value) : event.target.value;
        setConfig("value", value);
      }} />
      <p className="field-hint">Conditions read only the safe JSON input supplied when a workflow is executed.</p>
    </>}
    {["start", "end"].includes(node.type) && <p className="field-hint">This system node has no additional configuration.</p>}
  </div>;
}

function WorkflowCanvas({
  nodes,
  setNodes,
  onNodesChange,
  edges,
  setEdges,
  onEdgesChange,
  selectedNodeId,
  setSelectedNodeId,
  projects,
  members,
  roles,
  onSelectedNodeChange,
  onDeleteSelected,
}) {
  const flow = useReactFlow();
  const selectedNode = nodes.find((node) => node.id === selectedNodeId);
  const addNode = (type, position) => {
    const newNode = initialNode(type, position || { x: 160 + nodes.length * 22, y: 140 + nodes.length * 18 });
    setNodes((current) => [...current, newNode]);
    setSelectedNodeId(newNode.id);
  };
  const handleDrop = (event) => {
    event.preventDefault();
    const type = event.dataTransfer.getData("application/nexora-node");
    if (!NODE_TYPES.some((item) => item.type === type)) return;
    addNode(type, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }));
  };
  const connectNodes = (connection) => {
    setEdges((current) => addEdge({ ...connection, id: createId("edge"), type: "smoothstep" }, current));
  };
  const beforeDelete = ({ nodes: deletedNodes = [], edges: deletedEdges = [] }) => {
    const hasNodes = deletedNodes.length > 0;
    return !hasNodes || window.confirm(`Delete ${deletedNodes.length} node${deletedNodes.length === 1 ? "" : "s"} and ${deletedEdges.length} connection${deletedEdges.length === 1 ? "" : "s"}?`);
  };

  return <div className="workflow-editor-layout">
    <aside className="workflow-palette" aria-label="Workflow node palette">
      <div className="workflow-panel-title"><strong>Nodes</strong><small>Drag onto canvas or select</small></div>
      {NODE_TYPES.map((item) => <button
        className="workflow-palette-item"
        type="button"
        key={item.type}
        draggable
        onDragStart={(event) => { event.dataTransfer.setData("application/nexora-node", item.type); event.dataTransfer.effectAllowed = "move"; }}
        onClick={() => addNode(item.type)}
      >
        <span className={`workflow-node-dot ${item.type}`} /><span><strong>{item.label}</strong><small>{item.description}</small></span><CirclePlus size={14} />
      </button>)}
      <p className="workflow-palette-note">Graphs must have one Start node, at least one End node, and no cycles.</p>
    </aside>
    <section className="workflow-canvas-section" aria-label="Workflow canvas">
      <div className="workflow-canvas-toolbar">
        <span>{nodes.length} nodes · {edges.length} connections</span>
        <button className="icon-button" type="button" aria-label="Fit workflow to canvas" onClick={() => flow.fitView({ padding: 0.2 })}><Maximize size={14} /></button>
      </div>
      <div className="workflow-flow-canvas" onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }} onDrop={handleDrop}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={connectNodes}
          onNodeClick={(_event, node) => setSelectedNodeId(node.id)}
          onPaneClick={() => setSelectedNodeId("")}
          onBeforeDelete={beforeDelete}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          deleteKeyCode={["Backspace", "Delete"]}
          defaultEdgeOptions={{ type: "smoothstep" }}
          aria-label="Workflow graph editor"
        >
          <Background gap={20} size={1} /><Controls /><MiniMap pannable zoomable />
        </ReactFlow>
      </div>
    </section>
    <aside className="workflow-config-panel" aria-label="Node configuration">
      <div className="workflow-panel-title"><strong>Configuration</strong><small>Selected workflow step</small></div>
      <NodeConfiguration
        node={selectedNode}
        projects={projects}
        members={members}
        roles={roles}
        onChange={onSelectedNodeChange}
        onDelete={onDeleteSelected}
      />
    </aside>
  </div>;
}

export function WorkflowEditorPage() {
  const { workflowId } = useParams();
  const navigate = useNavigate();
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const organization = useSessionStore((state) => state.organizations.find((item) => item.id === organizationId));
  const canManage = organization?.permissions?.includes("workflows:manage");
  const [workflow, setWorkflow] = useState(null);
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [projects, setProjects] = useState([]);
  const [members, setMembers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [versions, setVersions] = useState([]);
  const [selectedNodeId, setSelectedNodeId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [validationErrors, setValidationErrors] = useState([]);
  const [latestExecution, setLatestExecution] = useState(null);
  const [executionLoadError, setExecutionLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    if (!canManage) {
      setLoading(false);
      setLoadError("You do not have permission to edit workflows.");
      return;
    }
    setLoading(true);
    setLoadError("");
    try {
      const [details, projectResult, memberResult, roleResult, versionResult] = await Promise.all([
        workflowApi.get(organizationId, workflowId),
        projectApi.list(organizationId, { page: 1, limit: 100 }),
        peopleApi.list(organizationId, { page: 1, limit: 100, status: "active" }),
        roleApi.list(organizationId),
        workflowApi.versions(organizationId, workflowId, { page: 1, limit: 100 }),
      ]);
      if (details.workflow.status === "archived") throw new Error("Archived workflows are read-only. View their retained versions and executions from the workflow list.");
      const source = details.draft || details.publishedVersion;
      if (!source) throw new Error("This workflow has no editable or published version.");
      setWorkflow(details.workflow);
      setNodes(source.nodes || []);
      setEdges(source.edges || []);
      setProjects(projectResult.items);
      setMembers(memberResult.items);
      setRoles(roleResult);
      setVersions(versionResult.items);
      setValidationErrors(source.validationErrors || []);
      setSelectedNodeId("");
      setLatestExecution(null);
      setExecutionLoadError("");
      if (details.workflow.currentPublishedVersion) {
        try {
          const executionResult = await workflowApi.executions(organizationId, workflowId, { page: 1, limit: 1 });
          setLatestExecution(executionResult.items[0] || null);
          setExecutionLoadError("");
        } catch (requestError) {
          setLatestExecution(null);
          setExecutionLoadError(getApiError(requestError));
        }
      }
    } catch (requestError) {
      setLoadError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [organizationId, workflowId, canManage, setEdges, setNodes]);

  useEffect(() => { void load(); }, [load, reloadKey]);

  const selectedNode = useMemo(() => nodes.find((node) => node.id === selectedNodeId), [nodes, selectedNodeId]);
  const departmentId = String(workflow?.departmentId?._id || workflow?.departmentId || "");
  const authorizedProjects = useMemo(() => projects.filter((project) =>
    String(project.departmentId?._id || project.departmentId) === departmentId), [projects, departmentId]);
  const authorizedMembers = useMemo(() => members.filter((member) =>
    (member.departmentIds || []).some((department) => String(department?._id || department) === departmentId)), [members, departmentId]);
  const displayedNodes = useMemo(() => nodes.map((node) => ({
    ...node,
    data: {
      ...node.data,
      executionState: latestExecution?.executionStatus === "running" && latestExecution.currentNodeId === node.id
        ? "running"
        : latestExecution?.nodeExecutionHistory?.find((entry) => entry.nodeId === node.id)?.status || null,
    },
  })), [nodes, latestExecution]);

  function updateSelectedNode(updatedNode) {
    const { executionState: _executionState, ...cleanData } = updatedNode.data;
    setNodes((current) => current.map((node) => node.id === updatedNode.id ? { ...updatedNode, data: cleanData } : node));
  }

  async function saveDraft() {
    if (!workflow) return null;
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const graph = serializableGraph(nodes, edges);
      const result = await workflowApi.saveDraft(organizationId, workflow._id, {
        name: workflow.name,
        description: workflow.description || "",
        ...graph,
      });
      setWorkflow(result.workflow);
      setValidationErrors(result.draft?.validationErrors || []);
      setSuccess(`Draft v${result.draft?.version} saved.`);
      await load();
      return result;
    } catch (requestError) {
      setError(getApiError(requestError));
      setValidationErrors(getWorkflowValidationErrors(requestError));
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function validateDraft() {
    const saved = await saveDraft();
    if (!saved) return;
    setError("");
    try {
      const validation = await workflowApi.validate(organizationId, workflow._id);
      setValidationErrors(validation.errors);
      if (validation.valid) setSuccess("Workflow validation passed. This draft is ready to publish.");
      else setError("Resolve the listed validation errors before publishing.");
    } catch (requestError) {
      setError(getApiError(requestError));
      setValidationErrors(getWorkflowValidationErrors(requestError));
    }
  }

  async function publishDraft() {
    if (!window.confirm("Publish this workflow version? Published versions cannot be edited.")) return;
    const saved = await saveDraft();
    if (!saved) return;
    setPublishing(true);
    setError("");
    setSuccess("");
    try {
      const validation = await workflowApi.validate(organizationId, workflow._id);
      setValidationErrors(validation.errors);
      if (!validation.valid) {
        setError("Resolve the listed validation errors before publishing.");
        return;
      }
      const result = await workflowApi.publish(organizationId, workflow._id);
      setWorkflow(result.workflow.workflow);
      setNodes(result.workflow.publishedVersion.nodes || []);
      setEdges(result.workflow.publishedVersion.edges || []);
      setSuccess(`Version ${result.version.version} was published.`);
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
      setValidationErrors(getWorkflowValidationErrors(requestError));
    } finally {
      setPublishing(false);
    }
  }

  if (loading) return <AppShell title="Workflow editor"><div className="table-state" role="status"><LoaderCircle className="spin" size={18} /> Loading workflow…</div></AppShell>;
  if (loadError) return <AppShell title="Workflow editor"><div className="table-state error-state" role="alert">{loadError}<Link className="button button-outline" to="/workflows">Back to workflows</Link><button className="button button-outline" type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button></div></AppShell>;
  if (!workflow) return <AppShell title="Workflow editor"><div className="table-state error-state" role="alert">Workflow could not be loaded.</div></AppShell>;

  return <AppShell title="Workflow editor">
    <div className="workflow-editor-heading">
      <div>
        <Link className="back-link" to="/workflows"><ArrowLeft size={14} /> Workflows</Link>
        <div className="workspace-title-row"><div><div className="eyebrow section-eyebrow">VERSIONED WORKFLOW</div><h1><input className="workflow-title-input" aria-label="Workflow name" minLength={2} maxLength={160} value={workflow.name} onChange={(event) => setWorkflow({ ...workflow, name: event.target.value })} /></h1></div><span className={`status-pill ${workflow.status}`}>{workflow.status}</span></div>
        <label className="visually-hidden" htmlFor="workflow-description">Workflow description</label>
        <textarea className="workflow-description-input" id="workflow-description" maxLength={2000} rows={2} value={workflow.description || ""} onChange={(event) => setWorkflow({ ...workflow, description: event.target.value })} placeholder="Describe this workflow" />
      </div>
      <div className="workflow-editor-actions">
        <Link className="button button-outline" to={`/workflows/${workflow._id}/executions`}><Activity size={14} />Execution history</Link>
        <button className="button button-outline" type="button" disabled={saving} onClick={() => void saveDraft()}>{saving ? <LoaderCircle className="spin" size={14} /> : <Save size={14} />}Save draft</button>
        <button className="button button-outline" type="button" disabled={saving} onClick={() => void validateDraft()}><Check size={14} />Validate</button>
        <button className="button button-primary" type="button" disabled={saving || publishing} onClick={() => void publishDraft()}>{publishing ? <LoaderCircle className="spin" size={14} /> : <Send size={14} />}Publish</button>
      </div>
    </div>
    {latestExecution && <div className={`workflow-execution-banner ${latestExecution.executionStatus}`} role="status">
      <Activity size={15} /> Latest persisted run: <strong>{latestExecution.executionStatus}</strong>
      {latestExecution.currentNodeId && <> · current node <code>{latestExecution.currentNodeId}</code></>}
      <Link to={`/workflows/${workflow._id}/executions/${latestExecution._id}`}>View run</Link>
    </div>}
    {executionLoadError && <p className="workflow-note" role="status">Execution activity could not be loaded: {executionLoadError}</p>}
    {error && <p className="form-error workflow-message" role="alert">{error}</p>}
    {success && <p className="form-success workflow-message" role="status">{success}</p>}
    {validationErrors.length > 0 && <section className="workflow-validation-errors" aria-label="Workflow validation errors">
      <div><CircleAlert size={16} /><strong>Workflow needs attention ({validationErrors.length})</strong></div>
      <ul>{validationErrors.map((item, index) => <li key={`${item.code}-${item.nodeId || "graph"}-${index}`}><strong>{item.nodeId ? `${item.nodeId}: ` : ""}</strong>{item.message}</li>)}</ul>
    </section>}
    <ReactFlowProvider>
      <WorkflowCanvas
        nodes={displayedNodes}
        setNodes={setNodes}
        onNodesChange={onNodesChange}
        edges={edges}
        setEdges={setEdges}
        onEdgesChange={onEdgesChange}
        selectedNodeId={selectedNodeId}
        setSelectedNodeId={setSelectedNodeId}
        projects={authorizedProjects}
        members={authorizedMembers}
        roles={roles}
        onSelectedNodeChange={updateSelectedNode}
        onDeleteSelected={() => {
          if (!selectedNode || !window.confirm(`Delete “${selectedNode.data.label}” and its connections?`)) return;
          setNodes((current) => current.filter((node) => node.id !== selectedNode.id));
          setEdges((current) => current.filter((edge) => edge.source !== selectedNode.id && edge.target !== selectedNode.id));
          setSelectedNodeId("");
        }}
      />
    </ReactFlowProvider>
    <section className="workflow-version-history">
      <div className="workflow-panel-title"><strong>Version history</strong><small>Published versions are immutable</small></div>
      {versions.length === 0 ? <p className="workflow-note">No workflow versions have been saved.</p>
        : <div className="workflow-version-list">{versions.map((version) => <details key={version._id}>
          <summary><strong>Version {version.version}</strong><span className={`status-pill ${version.status}`}>{version.status}</span>{version.publishedAt && <small>{new Date(version.publishedAt).toLocaleString()}</small>}</summary>
          <div className="workflow-version-detail">
            <span>{version.nodes?.length || 0} nodes · {version.edges?.length || 0} connections</span>
            <ul>{(version.nodes || []).map((node) => <li key={node.id}>{node.data?.label || node.type} <small>({node.type})</small></li>)}</ul>
            {version.validationErrors?.length > 0 && <p className="form-error">{version.validationErrors.length} validation issue(s) were recorded for this draft.</p>}
          </div>
        </details>)}</div>}
    </section>
  </AppShell>;
}
