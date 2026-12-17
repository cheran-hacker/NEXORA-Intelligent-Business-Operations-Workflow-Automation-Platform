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
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  GitBranch,
  Layers,
  LoaderCircle,
  RotateCw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { workflowApi } from "../workflows/workflowsApi.js";
import { departmentApi } from "../operations/operationsApi.js";
import { intelligenceApi } from "./intelligenceApi.js";

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "0s";
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  const totalMinutes = Math.round(ms / 60_000);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
}

function ProcessNode({ data, kind }) {
  return (
    <div className={`workflow-node ${kind} twin-node`}>
      {kind !== "start" && <Handle type="target" id="in" position={Position.Left} />}
      <span className="workflow-node-type">{kind}</span>
      <strong>{data.label}</strong>
      <small>{data.executionCount} runs · {data.failureCount} failed</small>
      {data.averageDurationMs > 0 && <small>Avg {formatDuration(data.averageDurationMs)}</small>}
      {kind !== "end" && <Handle type="source" id="out" position={Position.Right} />}
    </div>
  );
}

const processNodeTypes = {
  start: (props) => <ProcessNode {...props} kind="start" />,
  task: (props) => <ProcessNode {...props} kind="task" />,
  approval: (props) => <ProcessNode {...props} kind="approval" />,
  condition: (props) => <ProcessNode {...props} kind="condition" />,
  end: (props) => <ProcessNode {...props} kind="end" />,
};

function DiscoveryMap({ discovery }) {
  const { nodes, edges } = useMemo(() => {
    const rawNodes = discovery?.nodes || [];
    const rawTransitions = discovery?.transitions || [];
    const flowNodes = rawNodes.map((node, index) => ({
      id: node.nodeId,
      type: processNodeTypes[node.nodeType] ? node.nodeType : "task",
      position: { x: 40 + (index % 4) * 250, y: 40 + Math.floor(index / 4) * 140 },
      data: {
        label: node.label,
        executionCount: node.executionCount,
        failureCount: node.failureCount,
        averageDurationMs: node.averageDurationMs,
      },
    }));
    const flowEdges = rawTransitions.map((t) => ({
      id: t.id,
      source: t.from,
      target: t.to,
      animated: t.isRepeated || t.failedCount > 0,
      label: `${t.count}×${t.averageDurationMs ? ` (${formatDuration(t.averageDurationMs)})` : ""}`,
      markerEnd: { type: MarkerType.ArrowClosed },
      style: t.failedCount > 0
        ? { stroke: "#e55353", strokeWidth: 2 }
        : t.isRepeated
          ? { stroke: "#f59e0b", strokeWidth: 2 }
          : undefined,
    }));
    return { nodes: flowNodes, edges: flowEdges };
  }, [discovery]);

  if (!nodes.length) {
    return <div className="table-state">No recorded workflow activities in the selected window.</div>;
  }

  return (
    <div className="digital-twin-canvas" aria-label="Discovered process flow map">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={processNodeTypes}
        fitView
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={20} size={1} />
        <MiniMap pannable zoomable />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

export function ProcessMiningPage() {
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const [filters, setFilters] = useState({ workflowId: "", departmentId: "", status: "", from: "", to: "" });
  const [workflows, setWorkflows] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [overview, setOverview] = useState(null);
  const [discovery, setDiscovery] = useState(null);
  const [variants, setVariants] = useState([]);
  const [bottlenecks, setBottlenecks] = useState(null);
  const [conformance, setConformance] = useState(null);
  const [executionsData, setExecutionsData] = useState({ items: [], pagination: { page: 1, pages: 1, total: 0 } });
  const [recommendations, setRecommendations] = useState([]);
  const [selectedExecution, setSelectedExecution] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const queryParams = useMemo(() => {
    const params = {};
    if (filters.workflowId) params.workflowId = filters.workflowId;
    if (filters.departmentId) params.departmentId = filters.departmentId;
    if (filters.status) params.status = filters.status;
    if (filters.from) params.from = filters.from;
    if (filters.to) params.to = filters.to;
    return params;
  }, [filters]);

  useEffect(() => {
    let active = true;
    if (!organizationId) return;
    Promise.all([
      workflowApi.list(organizationId, { limit: 50 }).catch(() => ({ items: [] })),
      departmentApi.list(organizationId, { limit: 50 }).catch(() => ({ items: [] })),
    ]).then(([wf, dept]) => {
      if (!active) return;
      setWorkflows(wf.items || []);
      setDepartments(dept.items || []);
    });
    return () => { active = false; };
  }, [organizationId]);

  const loadAll = useCallback(async () => {
    if (!organizationId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [ov, disc, vars, btl, conf, execs, recs] = await Promise.all([
        intelligenceApi.processMiningOverview(organizationId, queryParams),
        intelligenceApi.processMiningDiscovery(organizationId, queryParams),
        intelligenceApi.processMiningVariants(organizationId, queryParams),
        intelligenceApi.processMiningBottlenecks(organizationId, queryParams),
        intelligenceApi.processMiningConformance(organizationId, queryParams),
        intelligenceApi.processMiningExecutions(organizationId, { ...queryParams, page, limit: 10 }),
        intelligenceApi.processMiningRecommendations(organizationId, queryParams),
      ]);
      setOverview(ov);
      setDiscovery(disc);
      setVariants(vars.variants || []);
      setBottlenecks(btl);
      setConformance(conf);
      setExecutionsData(execs);
      setRecommendations(recs.recommendations || []);
      setSelectedExecution((prev) => prev || execs.items?.[0] || null);
    } catch (err) {
      setError(getApiError(err));
    } finally {
      setLoading(false);
    }
  }, [organizationId, queryParams, page]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, reloadKey]);

  const sample = overview?.sample;

  return (
    <AppShell title="Process mining">
      <div className="workspace-page-head">
        <div>
          <div className="eyebrow">PROCESS MINING ENGINE</div>
          <h1>Observed Process Discovery & Conformance</h1>
          <p>Reconstructs actual workflow paths, bottlenecks, and deviations strictly from persisted execution, task, and approval records.</p>
        </div>
        <button type="button" className="btn btn-outline-secondary d-inline-flex align-items-center gap-2" onClick={() => setReloadKey((k) => k + 1)}>
          <RotateCw size={15} /> Refresh
        </button>
      </div>

      <section className="panel-card mb-3" aria-label="Process mining filters">
        <div className="row g-2 align-items-end">
          <div className="col-md-3">
            <label className="form-label small" htmlFor="pm-workflow">Workflow</label>
            <select id="pm-workflow" className="form-select form-select-sm" value={filters.workflowId}
              onChange={(e) => { setPage(1); setFilters((f) => ({ ...f, workflowId: e.target.value })); }}>
              <option value="">All authorized workflows</option>
              {workflows.map((w) => <option key={w._id} value={w._id}>{w.name}</option>)}
            </select>
          </div>
          <div className="col-md-2">
            <label className="form-label small" htmlFor="pm-dept">Department</label>
            <select id="pm-dept" className="form-select form-select-sm" value={filters.departmentId}
              onChange={(e) => { setPage(1); setFilters((f) => ({ ...f, departmentId: e.target.value })); }}>
              <option value="">All departments</option>
              {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </select>
          </div>
          <div className="col-md-2">
            <label className="form-label small" htmlFor="pm-status">Status</label>
            <select id="pm-status" className="form-select form-select-sm" value={filters.status}
              onChange={(e) => { setPage(1); setFilters((f) => ({ ...f, status: e.target.value })); }}>
              <option value="">All statuses</option>
              <option value="completed">Completed</option>
              <option value="running">Running</option>
              <option value="failed">Failed</option>
              <option value="pending">Pending</option>
            </select>
          </div>
          <div className="col-md-2">
            <label className="form-label small" htmlFor="pm-from">From</label>
            <input id="pm-from" type="date" className="form-control form-control-sm" value={filters.from}
              onChange={(e) => { setPage(1); setFilters((f) => ({ ...f, from: e.target.value })); }} />
          </div>
          <div className="col-md-2">
            <label className="form-label small" htmlFor="pm-to">To</label>
            <input id="pm-to" type="date" className="form-control form-control-sm" value={filters.to}
              onChange={(e) => { setPage(1); setFilters((f) => ({ ...f, to: e.target.value })); }} />
          </div>
          <div className="col-md-1">
            <button type="button" className="btn btn-sm btn-outline-secondary w-100"
              onClick={() => { setPage(1); setFilters({ workflowId: "", departmentId: "", status: "", from: "", to: "" }); }}>
              Reset
            </button>
          </div>
        </div>
      </section>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {loading && <div className="table-state" role="status"><LoaderCircle size={18} className="spin" /> Analyzing persisted workflow executions…</div>}

      {!loading && !error && sample && (
        <>
          <section className="intelligence-summary-grid" aria-label="Process overview">
            <article className="intelligence-summary-card">
              <div className="intelligence-summary-icon"><Activity size={17} /></div>
              <span>Executions analyzed</span>
              <strong>{sample.analyzedExecutions}</strong>
              <small>{sample.sampleCapped ? "Capped at 500 recent runs" : "All matching runs in window"}</small>
            </article>
            <article className="intelligence-summary-card">
              <div className="intelligence-summary-icon"><CheckCircle2 size={17} /></div>
              <span>Completion rate</span>
              <strong>{sample.completionRatePercent}%</strong>
              <small>{sample.completedExecutions} completed · {sample.failedExecutions} failed</small>
            </article>
            <article className="intelligence-summary-card">
              <div className="intelligence-summary-icon"><Clock3 size={17} /></div>
              <span>Average duration</span>
              <strong>{formatDuration(sample.averageDurationMs)}</strong>
              <small>Median {formatDuration(sample.medianDurationMs)}</small>
            </article>
            <article className="intelligence-summary-card">
              <div className="intelligence-summary-icon"><AlertTriangle size={17} /></div>
              <span>Identified bottlenecks</span>
              <strong>{sample.bottleneckCount}</strong>
              <small>Conformance {sample.conformanceRatePercent}%</small>
            </article>
          </section>

          {sample.analyzedExecutions === 0 ? (
            <section className="panel-card mt-3">
              <h2>No workflow executions recorded</h2>
              <p className="mb-0">Process discovery, variants, bottlenecks, and conformance findings will appear once published workflows execute in this organization.</p>
            </section>
          ) : (
            <>
              <section className="panel-card mt-3">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <h2 className="h5 mb-0 d-flex align-items-center gap-2"><GitBranch size={17} /> Process Discovery Map</h2>
                  <small className="text-muted">Amber = repeated · Red = failed transition</small>
                </div>
                <DiscoveryMap discovery={discovery} />
              </section>

              <div className="row g-3 mt-1">
                <div className="col-lg-7">
                  <section className="panel-card h-100">
                    <h2 className="h5 d-flex align-items-center gap-2"><Layers size={17} /> Process Variants</h2>
                    {variants.length === 0 ? (
                      <div className="table-state">No variants recorded.</div>
                    ) : (
                      <div className="table-scroll">
                        <table className="data-table">
                          <thead><tr><th>Workflow &amp; Version</th><th>Path</th><th>Runs</th><th>Completion</th><th>Avg Duration</th><th>Conformance</th></tr></thead>
                          <tbody>
                            {variants.map((v) => (
                              <tr key={v.variantId}>
                                <td><strong>{v.workflowName}</strong><small className="d-block">v{v.version || "—"}</small></td>
                                <td><small>{v.path.map((p) => p.label).join(" → ") || "No steps"}</small></td>
                                <td>{v.count} ({v.sharePercent}%)</td>
                                <td>{v.completionRatePercent}%</td>
                                <td>{formatDuration(v.averageDurationMs)}</td>
                                <td>{v.isConformant ? "Conformant" : v.hasRepeatedSteps ? "Repeated steps" : "Deviating"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                </div>

                <div className="col-lg-5">
                  <section className="panel-card h-100">
                    <h2 className="h5">Slowest Activities</h2>
                    {overview.slowestActivities?.length ? (
                      <div style={{ width: "100%", height: 220 }}>
                        <ResponsiveContainer>
                          <BarChart data={overview.slowestActivities}>
                            <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                            <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                            <YAxis tickFormatter={(v) => formatDuration(v)} tick={{ fontSize: 11 }} />
                            <Tooltip formatter={(v) => formatDuration(Number(v))} />
                            <Bar dataKey="averageDurationMs" fill="var(--accent, #795bf4)" radius={[4, 4, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <div className="table-state">Insufficient completed timing samples.</div>
                    )}
                  </section>
                </div>
              </div>

              <div className="row g-3 mt-1">
                <div className="col-lg-6">
                  <section className="panel-card h-100">
                    <h2 className="h5 d-flex align-items-center gap-2"><AlertTriangle size={17} /> Bottleneck Analysis</h2>
                    {!bottlenecks?.bottlenecks?.length ? (
                      <div className="table-state">No statistically supported bottlenecks detected (minimum {bottlenecks?.minimumSamplesRequired || 2} timing samples required).</div>
                    ) : (
                      <ul className="intelligence-evidence-list">
                        {bottlenecks.bottlenecks.map((b) => (
                          <li key={b.nodeId}>
                            <div>
                              <strong>{b.activity}</strong> <small>({b.nodeType})</small>
                              <small className="d-block">{b.explanation}</small>
                              <small className="d-block">Affected: {b.affectedExecutions} runs · Samples: {b.sampleCount}</small>
                            </div>
                            <span>{formatDuration(b.medianDurationMs)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>

                <div className="col-lg-6">
                  <section className="panel-card h-100">
                    <h2 className="h5 d-flex align-items-center gap-2"><ShieldAlert size={17} /> Conformance Checking</h2>
                    <p className="small text-muted">
                      Checked against exact execution versions: {conformance?.conformantCount || 0} conformant, {conformance?.deviatingCount || 0} deviating ({conformance?.conformanceRatePercent || 0}%).
                    </p>
                    {!conformance?.deviations?.length ? (
                      <div className="table-state">All analyzed executions conformed to their published workflow version.</div>
                    ) : (
                      <ul className="intelligence-evidence-list">
                        {conformance.deviations.slice(0, 6).map((d) => (
                          <li key={d.executionId}>
                            <div>
                              <strong>{d.workflowName} (v{d.version || "—"})</strong>
                              <small className="d-block">
                                {d.workflowFailed ? "Execution failed · " : ""}
                                {d.repeatedActivities.length ? `Repeated: ${d.repeatedActivities.join(", ")} · ` : ""}
                                {d.unexpectedActivities.length ? `Unexpected: ${d.unexpectedActivities.join(", ")} · ` : ""}
                                {d.expectedNotExecuted.length ? `Skipped: ${d.expectedNotExecuted.join(", ")}` : ""}
                              </small>
                            </div>
                            <small>{d.executionId.slice(-6)}</small>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              </div>

              <section className="panel-card mt-3">
                <h2 className="h5 d-flex align-items-center gap-2"><Sparkles size={17} /> Process Improvement Recommendations</h2>
                <p className="small text-muted">Deterministic recommendations grounded in measured evidence. Human approval is required before modifying any published workflow.</p>
                {!recommendations.length ? (
                  <div className="table-state">No evidence-backed improvement recommendations triggered in this window.</div>
                ) : (
                  <div className="row g-3">
                    {recommendations.map((rec) => (
                      <div className="col-md-6" key={rec.id}>
                        <article className="intelligence-finding severity-medium h-100">
                          <div className="intelligence-finding-header">
                            <span className="intelligence-severity severity-medium">{rec.confidence} confidence</span>
                            <small>{rec.affectedExecutions} affected runs</small>
                          </div>
                          <h3 className="h6 mt-2">{rec.title}</h3>
                          <p className="small mb-1">{rec.finding}</p>
                          <p className="small text-muted mb-1"><strong>Logic:</strong> {rec.detectionLogic}</p>
                          <p className="small mb-1"><strong>Suggested improvement:</strong> {rec.suggestedImprovement}</p>
                          <p className="small text-muted mb-0"><strong>Limitations:</strong> {rec.limitations}</p>
                        </article>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="panel-card mt-3">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <h2 className="h5 mb-0">Execution Explorer</h2>
                  <small className="text-muted">Page {executionsData.pagination?.page || 1} of {Math.max(1, executionsData.pagination?.pages || 1)}</small>
                </div>
                <div className="row g-3">
                  <div className="col-lg-6">
                    <div className="table-scroll">
                      <table className="data-table">
                        <thead><tr><th>Workflow</th><th>Status</th><th>Duration</th><th>Events</th></tr></thead>
                        <tbody>
                          {(executionsData.items || []).map((ex) => (
                            <tr key={ex.executionId} onClick={() => setSelectedExecution(ex)} style={{ cursor: "pointer" }}>
                              <td><strong>{ex.workflowName}</strong> <small>v{ex.version || "—"}</small></td>
                              <td>{ex.executionStatus}</td>
                              <td>{ex.durationMs !== null ? formatDuration(ex.durationMs) : "—"}</td>
                              <td>{ex.eventCount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="d-flex gap-2 mt-2">
                      <button type="button" className="btn btn-sm btn-outline-secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
                      <button type="button" className="btn btn-sm btn-outline-secondary" disabled={page >= (executionsData.pagination?.pages || 1)} onClick={() => setPage((p) => p + 1)}>Next</button>
                    </div>
                  </div>
                  <div className="col-lg-6">
                    <h3 className="h6">Event Timeline {selectedExecution ? `(${selectedExecution.executionId.slice(-6)})` : ""}</h3>
                    {!selectedExecution?.events?.length ? (
                      <div className="table-state">Select an execution to inspect its reconstructed events.</div>
                    ) : (
                      <ul className="intelligence-evidence-list">
                        {selectedExecution.events.map((ev, idx) => (
                          <li key={`${ev.eventType}-${idx}`}>
                            <div>
                              <strong>{ev.eventType}</strong> · {ev.activityName}
                              <small className="d-block">
                                {ev.derived ? "Derived event" : "Actual record"} · {ev.sourceRef?.model}
                              </small>
                            </div>
                            <small>{ev.timestamp ? new Date(ev.timestamp).toLocaleString() : "No timestamp"}</small>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </section>
            </>
          )}
        </>
      )}
    </AppShell>
  );
}
