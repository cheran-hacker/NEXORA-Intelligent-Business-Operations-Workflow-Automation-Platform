import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  AlertTriangle,
  GitFork,
  LoaderCircle,
  Network,
  RotateCw,
  Search,
  ShieldAlert,
} from "lucide-react";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { departmentApi } from "../operations/operationsApi.js";
import { intelligenceApi } from "./intelligenceApi.js";

const ENTITY_OPTIONS = [
  { id: "organization", label: "Organization" },
  { id: "department", label: "Department" },
  { id: "project", label: "Project" },
  { id: "task", label: "Task" },
  { id: "workflow", label: "Workflow" },
  { id: "execution", label: "Execution" },
  { id: "approval", label: "Approval" },
  { id: "member", label: "Member" },
];

const TYPE_ROW = {
  organization: 0,
  department: 1,
  project: 2,
  workflow: 2,
  task: 3,
  execution: 3,
  approval: 4,
  member: 4,
};

function DependencyNode({ data }) {
  return (
    <div
      className={`workflow-node twin-node ${data.isBlocked ? "border-danger" : ""}`}
      style={{
        outline: data.isHighlighted ? "2px solid var(--accent, #795bf4)" : undefined,
        opacity: data.dimmed ? 0.35 : 1,
      }}
    >
      <Handle type="target" id="in" position={Position.Left} />
      <span className="workflow-node-type">{data.entityType}</span>
      <strong>{data.label}</strong>
      <small>{data.status}{data.isBlocked ? " · BLOCKED" : ""}</small>
      <Handle type="source" id="out" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { entity: DependencyNode };

export function DependencyGraphPage() {
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const [departments, setDepartments] = useState([]);
  const [departmentId, setDepartmentId] = useState("");
  const [selectedTypes, setSelectedTypes] = useState([]);
  const [search, setSearch] = useState("");
  const [graphData, setGraphData] = useState(null);
  const [selectedNodeId, setSelectedNodeId] = useState("");
  const [impactData, setImpactData] = useState(null);
  const [impactLoading, setImpactLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    if (!organizationId) return;
    departmentApi.list(organizationId, { limit: 50 })
      .then((res) => {
        if (active) setDepartments(res.items || []);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [organizationId]);

  const loadGraph = useCallback(async () => {
    if (!organizationId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const params = {};
      if (departmentId) params.departmentId = departmentId;
      if (selectedTypes.length) params.entityTypes = selectedTypes.join(",");
      if (search.trim()) params.search = search.trim();
      const data = await intelligenceApi.dependencyGraph(organizationId, params);
      setGraphData(data);
    } catch (err) {
      setError(getApiError(err));
    } finally {
      setLoading(false);
    }
  }, [organizationId, departmentId, selectedTypes, search]);

  useEffect(() => {
    void loadGraph();
  }, [loadGraph, reloadKey]);

  const handleSelectNode = useCallback(async (nodeId) => {
    setSelectedNodeId(nodeId);
    if (!organizationId || !nodeId) return;
    setImpactLoading(true);
    try {
      const res = await intelligenceApi.dependencyImpact(organizationId, nodeId);
      setImpactData(res);
    } catch {
      setImpactData(null);
    } finally {
      setImpactLoading(false);
    }
  }, [organizationId]);

  const highlightedSet = useMemo(() => {
    if (!impactData) return new Set();
    return new Set([
      impactData.node?.id,
      ...(impactData.upstream || []).map((n) => n.id),
      ...(impactData.downstream || []).map((n) => n.id),
    ].filter(Boolean));
  }, [impactData]);

  const { flowNodes, flowEdges } = useMemo(() => {
    const rawNodes = graphData?.nodes || [];
    const rawEdges = graphData?.edges || [];
    const colCounters = new Map();

    const nodes = rawNodes.map((node) => {
      const row = TYPE_ROW[node.entityType] ?? 3;
      const col = colCounters.get(row) || 0;
      colCounters.set(row, col + 1);
      const hasHighlight = highlightedSet.size > 0;
      const isHighlighted = highlightedSet.has(node.id);
      return {
        id: node.id,
        type: "entity",
        position: { x: 40 + col * 240, y: 40 + row * 145 },
        data: {
          ...node,
          isBlocked: Boolean(node.meta?.isBlocked),
          isHighlighted,
          dimmed: hasHighlight && !isHighlighted,
        },
      };
    });

    const edges = rawEdges.map((edge) => {
      const inChain = highlightedSet.size > 0 && highlightedSet.has(edge.source) && highlightedSet.has(edge.target);
      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.label,
        animated: edge.type === "DEPENDS_ON" || inChain,
        markerEnd: { type: MarkerType.ArrowClosed },
        style: inChain
          ? { stroke: "var(--accent, #795bf4)", strokeWidth: 2.5 }
          : edge.type === "DEPENDS_ON"
            ? { stroke: "#f59e0b", strokeWidth: 2 }
            : edge.derived
              ? { strokeDasharray: "5 5" }
              : undefined,
      };
    });

    return { flowNodes: nodes, flowEdges: edges };
  }, [graphData, highlightedSet]);

  const toggleType = (typeId) => {
    setSelectedTypes((prev) =>
      prev.includes(typeId) ? prev.filter((t) => t !== typeId) : [...prev, typeId]);
  };

  return (
    <AppShell title="Dependency graph">
      <div className="workspace-page-head">
        <div>
          <div className="eyebrow">ORGANIZATIONAL DEPENDENCY GRAPH</div>
          <h1>Cross-Entity Dependency &amp; Impact Explorer</h1>
          <p>Visualizes verified relationships across departments, projects, tasks, workflows, executions, and approvals.</p>
        </div>
        <button type="button" className="btn btn-outline-secondary d-inline-flex align-items-center gap-2" onClick={() => setReloadKey((k) => k + 1)}>
          <RotateCw size={15} /> Refresh
        </button>
      </div>

      <section className="panel-card mb-3" aria-label="Dependency graph filters">
        <div className="row g-2 align-items-end">
          <div className="col-md-4">
            <label className="form-label small" htmlFor="dg-search">Search entities</label>
            <div className="input-group input-group-sm">
              <span className="input-group-text"><Search size={14} /></span>
              <input id="dg-search" type="text" className="form-control" placeholder="Filter by name or title..."
                value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
          <div className="col-md-3">
            <label className="form-label small" htmlFor="dg-dept">Department</label>
            <select id="dg-dept" className="form-select form-select-sm" value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">All authorized departments</option>
              {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </select>
          </div>
          <div className="col-md-5">
            <div className="d-flex flex-wrap gap-1">
              {ENTITY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`btn btn-sm ${selectedTypes.includes(opt.id) ? "btn-primary" : "btn-outline-secondary"}`}
                  onClick={() => toggleType(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {loading && <div className="table-state" role="status"><LoaderCircle size={18} className="spin" /> Building dependency graph…</div>}

      {!loading && !error && graphData && (
        <>
          <section className="intelligence-summary-grid" aria-label="Dependency summary">
            <article className="intelligence-summary-card">
              <div className="intelligence-summary-icon"><Network size={17} /></div>
              <span>Entities in graph</span>
              <strong>{graphData.summary.nodeCount}</strong>
              <small>{graphData.summary.edgeCount} verified relationships</small>
            </article>
            <article className="intelligence-summary-card">
              <div className="intelligence-summary-icon"><AlertTriangle size={17} /></div>
              <span>Blocked tasks</span>
              <strong>{graphData.summary.blockedTaskCount}</strong>
              <small>Explicit or upstream-blocked</small>
            </article>
            <article className="intelligence-summary-card">
              <div className="intelligence-summary-icon"><GitFork size={17} /></div>
              <span>Cross-department links</span>
              <strong>{graphData.summary.crossDepartmentCount}</strong>
              <small>{graphData.summary.explicitTaskDependencyCount} task dependencies</small>
            </article>
            <article className="intelligence-summary-card">
              <div className="intelligence-summary-icon"><ShieldAlert size={17} /></div>
              <span>Circular dependencies</span>
              <strong>{graphData.summary.circularDependencyCount}</strong>
              <small>{graphData.criticalPath?.available ? "Critical path available" : "Critical path unavailable"}</small>
            </article>
          </section>

          {graphData.nodes.length === 0 ? (
            <section className="panel-card mt-3">
              <h2>No dependency graph records</h2>
              <p className="mb-0">No matching departments, projects, tasks, workflows, or approvals were found in your authorized scope.</p>
            </section>
          ) : (
            <div className="row g-3 mt-1">
              <div className="col-lg-8">
                <section className="panel-card h-100">
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <h2 className="h5 mb-0">Interactive Dependency Graph</h2>
                    <small className="text-muted">Click any node to inspect upstream &amp; downstream impact</small>
                  </div>
                  <div className="digital-twin-canvas" aria-label="Organizational dependency graph">
                    <ReactFlow
                      nodes={flowNodes}
                      edges={flowEdges}
                      nodeTypes={nodeTypes}
                      fitView
                      onNodeClick={(_evt, node) => void handleSelectNode(node.id)}
                      nodesDraggable={false}
                      nodesConnectable={false}
                      proOptions={{ hideAttribution: true }}
                    >
                      <Background gap={20} size={1} />
                      <MiniMap pannable zoomable />
                      <Controls showInteractive={false} />
                    </ReactFlow>
                  </div>
                </section>
              </div>

              <div className="col-lg-4">
                <section className="panel-card h-100" aria-label="Node detail and impact analysis">
                  <h2 className="h5">Node Detail &amp; Impact</h2>
                  {!selectedNodeId && (
                    <div className="table-state">Select a node in the graph to inspect upstream blockers and downstream impact.</div>
                  )}
                  {impactLoading && <div className="table-state" role="status">Analyzing impact…</div>}
                  {!impactLoading && impactData && (
                    <div>
                      <div className="mb-2">
                        <span className="badge bg-secondary me-2">{impactData.node.entityType}</span>
                        <strong>{impactData.node.label}</strong>
                        <small className="d-block text-muted">Status: {impactData.node.status}</small>
                      </div>
                      <p className="small">{impactData.impact.explanation}</p>

                      <h3 className="h6 mt-3">Upstream ({impactData.upstream.length})</h3>
                      {impactData.upstream.length === 0 ? (
                        <p className="small text-muted">No upstream dependencies.</p>
                      ) : (
                        <ul className="intelligence-evidence-list">
                          {impactData.upstream.slice(0, 6).map((n) => (
                            <li key={n.id}><span>{n.label}</span><small>{n.entityType}</small></li>
                          ))}
                        </ul>
                      )}

                      <h3 className="h6 mt-3">Downstream Impact ({impactData.downstream.length})</h3>
                      {impactData.downstream.length === 0 ? (
                        <p className="small text-muted">No downstream dependents.</p>
                      ) : (
                        <ul className="intelligence-evidence-list">
                          {impactData.downstream.slice(0, 8).map((n) => (
                            <li key={n.id}><span>{n.label}</span><small>{n.entityType} · {n.status}</small></li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
