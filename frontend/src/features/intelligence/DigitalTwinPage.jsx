import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Activity, CircleAlert, LoaderCircle, RotateCw, Sigma, Workflow } from "lucide-react";
import { Link } from "react-router-dom";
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
import { intelligenceApi } from "./intelligenceApi.js";

const EMPTY_SCENARIO = {
  name: "",
  taskTimeReductionPercent: 10,
  approvalWaitReductionHours: 0,
  expectedWeeklyRuns: 10,
};

function TwinNode({ data, kind }) {
  return (
    <div className={`workflow-node ${kind} twin-node`}>
      {kind !== "start" && <Handle type="target" id="in" position={Position.Left} />}
      <span className="workflow-node-type">{kind}</span>
      <strong>{data.label}</strong>
      <small>{data.executions} observed · {data.failures} failed</small>
      {data.averageDurationMs > 0 && <small>Avg {formatDuration(data.averageDurationMs)}</small>}
      {kind !== "end" && kind !== "condition" && <Handle type="source" id="out" position={Position.Right} />}
      {kind === "condition" && <>
        <Handle type="source" id="true" position={Position.Right} style={{ top: "38%" }} />
        <Handle type="source" id="false" position={Position.Right} style={{ top: "72%" }} />
      </>}
    </div>
  );
}

const twinNodeTypes = {
  start: (props) => <TwinNode {...props} kind="start" />,
  task: (props) => <TwinNode {...props} kind="task" />,
  approval: (props) => <TwinNode {...props} kind="approval" />,
  condition: (props) => <TwinNode {...props} kind="condition" />,
  end: (props) => <TwinNode {...props} kind="end" />,
};

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const totalMinutes = Math.round(ms / 60000);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
}

function TwinGraph({ digitalTwin }) {
  const stats = useMemo(() => new Map(digitalTwin.nodes.map((node) => [node.nodeId, node])), [digitalTwin.nodes]);
  const nodes = useMemo(() => digitalTwin.graph.nodes.map((node) => {
    const metrics = stats.get(node.id) || {};
    return {
      ...node,
      data: {
        ...node.data,
        label: node.data?.label || node.type,
        executions: metrics.executions || 0,
        failures: metrics.failures || 0,
        averageDurationMs: metrics.averageDurationMs || 0,
      },
    };
  }), [digitalTwin.graph.nodes, stats]);
  return (
    <div className="digital-twin-canvas" aria-label="Published workflow digital twin">
      <ReactFlow nodes={nodes} edges={digitalTwin.graph.edges} nodeTypes={twinNodeTypes} fitView
        nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} proOptions={{ hideAttribution: true }}>
        <Background gap={20} size={1} />
        <MiniMap pannable zoomable />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

function Metric({ label, value, note }) {
  return <article className="intelligence-summary-card"><span>{label}</span><strong>{value}</strong><small>{note}</small></article>;
}

export function DigitalTwinPage({ mode = "twin" }) {
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const [workflows, setWorkflows] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [digitalTwin, setDigitalTwin] = useState(null);
  const [simulations, setSimulations] = useState([]);
  const [simulationPagination, setSimulationPagination] = useState(null);
  const [scenario, setScenario] = useState(EMPTY_SCENARIO);
  const [lastSimulation, setLastSimulation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const isSimulator = mode === "simulator";

  const loadWorkflows = useCallback(async () => {
    if (!organizationId) {
      setWorkflows([]);
      setSelectedId("");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const result = await workflowApi.list(organizationId, { page: 1, limit: 100, status: "published" });
      const published = result.items.filter((workflow) => workflow.status === "published" && workflow.currentPublishedVersionId);
      setWorkflows(published);
      setSelectedId((current) => published.some((workflow) => workflow._id === current) ? current : published[0]?._id || "");
    } catch (requestError) {
      setError(getApiError(requestError));
      setWorkflows([]);
      setSelectedId("");
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => { void loadWorkflows(); }, [loadWorkflows, reloadKey]);

  const loadTwin = useCallback(async () => {
    if (!organizationId || !selectedId) {
      setDigitalTwin(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const twin = await intelligenceApi.digitalTwin(organizationId, selectedId);
      setDigitalTwin(twin);
    } catch (requestError) {
      setError(getApiError(requestError));
      setDigitalTwin(null);
    } finally {
      setLoading(false);
    }
  }, [organizationId, selectedId]);
  useEffect(() => { void loadTwin(); }, [loadTwin]);

  const loadSimulations = useCallback(async () => {
    if (!organizationId || !isSimulator) return;
    try {
      const result = await intelligenceApi.listSimulations(organizationId, { page: 1, limit: 20 });
      setSimulations(result.items);
      setSimulationPagination(result.pagination);
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }, [organizationId, isSimulator]);
  useEffect(() => { void loadSimulations(); }, [loadSimulations, reloadKey]);

  async function submitScenario(event) {
    event.preventDefault();
    if (!digitalTwin) return;
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const created = await intelligenceApi.simulate(organizationId, {
        workflowId: selectedId,
        name: scenario.name,
        taskTimeReductionPercent: Number(scenario.taskTimeReductionPercent),
        approvalWaitReductionHours: Number(scenario.approvalWaitReductionHours),
        expectedWeeklyRuns: Number(scenario.expectedWeeklyRuns),
      });
      setLastSimulation(created);
      setSimulations((current) => [created, ...current].slice(0, 20));
      setScenario(EMPTY_SCENARIO);
      setSuccess("Hypothetical scenario saved. No workflow or operational records were changed.");
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  const chartData = useMemo(() => (digitalTwin?.nodes || [])
    .filter((node) => node.sampleCount)
    .map((node) => ({
      name: node.label,
      durationMinutes: Math.round(node.averageDurationMs / 60000),
      failedRuns: node.failures,
    })), [digitalTwin]);

  const title = isSimulator ? "What-if simulator" : "Workflow digital twin";
  return <AppShell title={title}>
    <div className="workspace-title-row">
      <div><div className="eyebrow section-eyebrow">{isSimulator ? "SCENARIO ANALYSIS" : "OBSERVED WORKFLOW MODEL"}</div><h1>{title}</h1></div>
      <div className="intelligence-updated">
        <Link className={`button ${isSimulator ? "button-outline" : "button-primary"}`} to="/simulator"><Sigma size={14} /> What-if simulator</Link>
        <button className="button button-outline" type="button" disabled={loading} onClick={() => setReloadKey((key) => key + 1)}><RotateCw size={13} /> Refresh</button>
      </div>
    </div>
    <p className="module-intro">{isSimulator
      ? "Test explicit process-improvement assumptions against measured execution timings. Scenarios are projections only and never alter published workflows or real tasks."
      : "This model shows the currently published graph alongside execution history observed during the last 90 days. It does not simulate or modify live operations."}</p>
    <div className="digital-twin-controls">
      <label htmlFor="twin-workflow">Published workflow</label>
      <select id="twin-workflow" value={selectedId} onChange={(event) => setSelectedId(event.target.value)} disabled={loading || !workflows.length}>
        {workflows.length ? workflows.map((workflow) => <option value={workflow._id} key={workflow._id}>{workflow.name} · v{workflow.currentPublishedVersion}</option>)
          : <option value="">No published workflows available</option>}
      </select>
      {digitalTwin && <span>Observations: {digitalTwin.sample.executions}{digitalTwin.sample.capped ? "+" : ""} runs · last {digitalTwin.observationWindow.days} days</span>}
    </div>
    {error && <div className="intelligence-page-error" role="alert"><CircleAlert size={15} />{error}</div>}
    {success && <div className="intelligence-page-success" role="status">{success}</div>}
    {loading ? <div className="table-state" role="status"><LoaderCircle className="spin" size={17} /> Loading workflow history…</div>
      : !digitalTwin ? <div className="workspace-empty digital-twin-empty">
        <span className="empty-kicker">NO PUBLISHED WORKFLOW</span><h2>Publish a workflow to build its digital twin.</h2>
        <p>Only persisted execution records are used. A workflow with no completed, timed runs cannot produce a what-if estimate.</p>
        <Link className="button button-outline" to="/workflows">Open workflows</Link>
      </div>
        : isSimulator ? (
          <div className="simulator-layout">
            <section className="workspace-card intelligence-panel">
              <div className="intelligence-panel-heading"><div><h2>Define a scenario</h2><p>Inputs are explicit assumptions; baseline is measured from completed runs.</p></div><Sigma size={18} /></div>
              <form className="operation-form simulator-form" onSubmit={(event) => void submitScenario(event)}>
                <label className="field-label" htmlFor="scenario-name">Scenario name</label>
                <input id="scenario-name" required minLength={2} maxLength={120} value={scenario.name} onChange={(event) => setScenario({ ...scenario, name: event.target.value })} placeholder="Reduce review delays" />
                <label className="field-label" htmlFor="task-reduction">Task step time reduction · {scenario.taskTimeReductionPercent}%</label>
                <input id="task-reduction" type="range" min="0" max="50" step="1" value={scenario.taskTimeReductionPercent} onChange={(event) => setScenario({ ...scenario, taskTimeReductionPercent: event.target.value })} />
                <label className="field-label" htmlFor="approval-reduction">Approval-stage time reduced · assumed hours</label>
                <input id="approval-reduction" type="number" min="0" max="24" step="0.25" required value={scenario.approvalWaitReductionHours} onChange={(event) => setScenario({ ...scenario, approvalWaitReductionHours: event.target.value })} />
                <small className="workflow-note">The recorded timing covers the full approval node; reviewer queue time is not measured separately. The assumed savings are capped at that observed stage duration.</small>
                <label className="field-label" htmlFor="weekly-runs">Expected workflow runs per week</label>
                <input id="weekly-runs" type="number" min="1" max="10000" step="1" required value={scenario.expectedWeeklyRuns} onChange={(event) => setScenario({ ...scenario, expectedWeeklyRuns: event.target.value })} />
                <button className="button button-primary" type="submit" disabled={saving || !digitalTwin.metrics.measuredExecutionCount}>
                  {saving ? <LoaderCircle className="spin" size={14} /> : <Sigma size={14} />} Save hypothetical simulation
                </button>
                {!digitalTwin.metrics.measuredExecutionCount && <small className="workflow-note">Completed timed runs are required before modeling a baseline.</small>}
              </form>
            </section>
            <section className="workspace-card intelligence-panel">
              <div className="intelligence-panel-heading"><div><h2>Measured baseline</h2><p>Published version {digitalTwin.workflow.publishedVersion} · completed observations only</p></div><Activity size={18} /></div>
              <div className="intelligence-summary-grid simulator-metrics">
                <Metric label="Observed runs" value={digitalTwin.metrics.observedExecutionCount} note={`Last ${digitalTwin.metrics.historyWindowDays} days`} />
                <Metric label="Measured runs" value={digitalTwin.metrics.measuredExecutionCount} note="Completed with timings" />
                <Metric label="Average cycle" value={formatDuration(digitalTwin.metrics.averageCycleTimeMs)} note="Observed start to finish" />
                <Metric label="Failure rate" value={`${digitalTwin.metrics.failureRatePercent}%`} note="Observed run sample" />
              </div>
              <p className="workflow-note">These are sample averages for the selected published version, not service-level targets. Incomplete and failed runs are excluded from cycle-time measurement.</p>
              {lastSimulation && <div className="simulator-result">
                <strong>{lastSimulation.name} · projection</strong>
                <span>Estimated cycle: {formatDuration(lastSimulation.projection.estimatedCycleTimeMs)}</span>
                <span>Estimated saved: {formatDuration(lastSimulation.projection.estimatedTimeSavedPerRunMs)} per run</span>
                <span>{lastSimulation.projection.estimatedWeeklyHoursSaved} hours/week at the entered run volume</span>
                <small>Hypothetical only. This projection does not predict quality, approval outcomes, or completion probability.</small>
              </div>}
            </section>
            <section className="workspace-card intelligence-panel simulator-history">
              <div className="intelligence-panel-heading"><div><h2>Saved scenarios</h2><p>{simulationPagination?.total || 0} persisted scenarios in your authorized scope</p></div></div>
              {simulations.length ? <div className="table-scroll"><table className="data-table">
                <thead><tr><th>Scenario</th><th>Workflow</th><th>Version</th><th>Saved</th><th>Projected weekly hours saved</th></tr></thead>
                <tbody>{simulations.map((item) => <tr key={item._id}><td>{item.name}</td><td>{item.workflowId?.name || digitalTwin.workflow.name}</td><td>v{item.workflowVersionId?.version || digitalTwin.workflow.publishedVersion}</td><td>{new Date(item.createdAt).toLocaleDateString()}</td><td>{item.projection.estimatedWeeklyHoursSaved}</td></tr>)}</tbody>
              </table></div> : <div className="table-state">No saved scenarios yet.</div>}
            </section>
          </div>
        ) : (
          <>
            <section className="intelligence-summary-grid twin-summary">
              <Metric label="Observed runs" value={digitalTwin.metrics.observedExecutionCount} note={digitalTwin.sample.capped ? "Sample capped at 500" : "Current published version"} />
              <Metric label="Completed runs" value={digitalTwin.metrics.completedExecutionCount} note="Persisted executions" />
              <Metric label="Average cycle" value={formatDuration(digitalTwin.metrics.averageCycleTimeMs)} note="Completed runs" />
              <Metric label="Failure rate" value={`${digitalTwin.metrics.failureRatePercent}%`} note="Observed run sample" />
            </section>
            <div className="digital-twin-status-line">
              {Object.entries(digitalTwin.statusCounts).map(([status, count]) => <span className={`status-pill ${status}`} key={status}>{status}: {count}</span>)}
              <span className="workflow-note">Run sample · maximum 500 executions</span>
            </div>
            {!digitalTwin.metrics.measuredExecutionCount && <div className="workspace-card intelligence-panel twin-no-sample">
              <CircleAlert size={16} /><span>No completed executions contain complete node timing data. The graph is still shown, but duration charts and scenario estimates remain unavailable until real runs provide timing evidence.</span>
            </div>}
            <section className="workspace-card intelligence-panel twin-graph-panel">
              <div className="intelligence-panel-heading"><div><h2>{digitalTwin.workflow.name}</h2><p>Published workflow version {digitalTwin.workflow.publishedVersion} · read-only observed model</p></div><Workflow size={18} /></div>
              <TwinGraph digitalTwin={digitalTwin} />
            </section>
            <section className="workspace-card intelligence-panel twin-timing-panel">
              <div className="intelligence-panel-heading"><div><h2>Observed node timings</h2><p>Average completed-node duration by node across the current version's run sample</p></div></div>
              {chartData.length ? <div className="twin-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 10, right: 12, left: 0, bottom: 30 }}>
                    <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" />
                    <XAxis dataKey="name" tick={{ fill: "var(--text-muted)", fontSize: 9 }} angle={-20} textAnchor="end" />
                    <YAxis tick={{ fill: "var(--text-faint)", fontSize: 8 }} unit="m" />
                    <Tooltip formatter={(value, name) => [name === "durationMinutes" ? `${value} min` : value, name === "durationMinutes" ? "Average time" : "Failed attempts"]} />
                    <Bar dataKey="durationMinutes" name="Average duration" fill="var(--accent-strong)" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="failedRuns" name="Failed attempts" fill="#e87983" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div> : <div className="table-state">No completed node durations are available for this published version.</div>}
            </section>
          </>
        )}
  </AppShell>;
}
