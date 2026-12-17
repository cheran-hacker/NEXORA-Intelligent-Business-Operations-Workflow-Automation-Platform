import { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, ArrowRight, CircleCheck, Clock3, RotateCw, UsersRound } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { intelligenceApi } from "./intelligenceApi.js";

const VIEWS = {
  overview: { title: "Operational intelligence", eyebrow: "EVIDENCE-BASED OPERATIONS" },
  bottlenecks: { title: "Bottlenecks", eyebrow: "FRICTION SIGNALS" },
  workforce: { title: "Workforce intelligence", eyebrow: "CURRENT WORKLOAD" },
  risks: { title: "Risk indicators", eyebrow: "RELIABILITY & EXPOSURE" },
};

function formatTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function SummaryCard({ label, value, note, icon: Icon }) {
  return (
    <article className="intelligence-summary-card">
      <div className="intelligence-summary-icon"><Icon size={17} /></div>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}

function EvidenceList({ finding }) {
  if (!finding.evidence.length) {
    return <p className="intelligence-evidence-note">The count is computed from matching records. No sample records are available to display.</p>;
  }
  return (
    <ul className="intelligence-evidence-list">
      {finding.evidence.map((item) => (
        <li key={`${item.resourceType}-${item.id}`}>
          <span><strong>{item.title}</strong><small>{item.departmentName}{item.status ? ` · ${item.status.replaceAll("_", " ")}` : ""}{item.detail ? ` · ${item.detail}` : ""}</small></span>
          <small>{item.dueDate ? `Due ${new Date(item.dueDate).toLocaleDateString()}` : formatTime(item.createdAt || item.updatedAt)}</small>
        </li>
      ))}
    </ul>
  );
}

function FindingCard({ finding }) {
  return (
    <article className={`intelligence-finding severity-${finding.severity}`}>
      <div className="intelligence-finding-header">
        <span className="intelligence-finding-icon"><AlertTriangle size={16} /></span>
        <span className={`intelligence-severity severity-${finding.severity}`}>{finding.severity}</span>
      </div>
      <div className="intelligence-finding-title"><h2>{finding.title}</h2><strong>{finding.count}</strong></div>
      <p>{finding.description}</p>
      <div className="intelligence-evidence-meta">Evidence · {finding.evidence.length} of {finding.count} matching records shown</div>
      <EvidenceList finding={finding} />
      <div className="intelligence-recommendation"><strong>Suggested next step</strong><span>{finding.recommendation}</span></div>
      <Link to={finding.href} className="text-link">Review records <ArrowRight size={14} /></Link>
    </article>
  );
}

function DepartmentBars({ departments }) {
  const max = Math.max(1, ...departments.map((department) => department.openTasks));
  if (!departments.length || departments.every((department) => department.openTasks === 0)) {
    return <div className="table-state">No open tasks in the departments you can access.</div>;
  }
  return (
    <div className="intelligence-department-bars" role="list" aria-label="Open tasks by department">
      {departments.map((department) => (
        <div className="intelligence-bar-row" role="listitem" key={department.id}>
          <span>{department.name}</span>
          <div className="intelligence-bar-track" aria-hidden="true"><i style={{ width: `${Math.max(3, department.openTasks / max * 100)}%` }} /></div>
          <strong>{department.openTasks}</strong>
        </div>
      ))}
    </div>
  );
}

function WorkforceTable({ overview }) {
  if (!overview.workforceAvailable) {
    return <div className="table-state">Team workload details are available to organization administrators and authorized managers.</div>;
  }
  if (!overview.workforce.length) {
    return <div className="table-state">No assigned open tasks were found in your authorized departments.</div>;
  }
  return (
    <div className="table-scroll">
      <table className="data-table intelligence-workforce-table">
        <thead><tr><th>Team member</th><th>Department</th><th>Open tasks</th><th>Overdue</th><th>No update · 7 days</th></tr></thead>
        <tbody>{overview.workforce.map((member) => (
          <tr key={`${member.membershipId}-${member.departmentId}`}>
            <td><strong>{member.name}</strong></td><td>{member.departmentName}</td>
            <td>{member.openTasks}</td><td>{member.overdueTasks}</td><td>{member.staleTasks}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export function IntelligencePage() {
  const { view: requestedView } = useParams();
  const view = VIEWS[requestedView || "overview"] ? requestedView || "overview" : "overview";
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    if (!organizationId) {
      setOverview(null);
      setLoading(false);
      setError("");
      return;
    }
    setLoading(true);
    setError("");
    try {
      setOverview(await intelligenceApi.overview(organizationId));
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => { void load(); }, [load, reloadKey]);

  const page = VIEWS[view];
  const visibleFindings = (overview?.findings || []).filter((finding) => {
    if (view === "bottlenecks") return finding.type === "friction" || finding.type === "queue";
    if (view === "risks") return finding.type === "reliability";
    return true;
  });
  const summary = overview?.summary;

  return (
    <AppShell title={page.title}>
      <div className="workspace-title-row">
        <div><div className="eyebrow section-eyebrow">{page.eyebrow}</div><h1>{page.title}</h1></div>
        {overview && <div className="intelligence-updated">
          <span className="workspace-status"><span /> LIVE DATA · {formatTime(overview.generatedAt)}</span>
          <button className="button button-outline" type="button" disabled={loading} onClick={() => setReloadKey((key) => key + 1)}>
            <RotateCw size={13} /> Refresh
          </button>
        </div>}
      </div>
      <p className="module-intro">Signals are computed from persisted work in your authorized organization scope. Recommendations are deterministic review prompts, not AI-generated conclusions.</p>
      <nav className="intelligence-tabs" aria-label="Operational intelligence views">
        {Object.entries(VIEWS).map(([key, item]) => (
          <Link key={key} className={view === key ? "active" : ""} to={key === "overview" ? "/intelligence" : `/intelligence/${key}`}>{item.title}</Link>
        ))}
      </nav>

      {loading ? <div className="table-state" role="status">Analyzing current operational records…</div>
        : error ? <div className="workspace-empty"><p className="form-error" role="alert">{error}</p><button className="button button-outline" type="button" onClick={() => setReloadKey((key) => key + 1)}><RotateCw size={14} /> Retry</button></div>
          : !overview ? <div className="table-state">Select an organization to load operational intelligence.</div>
            : view === "workforce" ? (
              <section className="workspace-card intelligence-panel">
                <div className="intelligence-panel-heading"><div><h2>Assigned workload</h2><p>Counts include active tasks; they are not a performance or capacity score.</p></div><UsersRound size={18} /></div>
                <WorkforceTable overview={overview} />
              </section>
            ) : (
              <>
                {view === "overview" && <>
                  <section className="intelligence-summary-grid" aria-label="Operational summary">
                    <SummaryCard label="Open tasks" value={summary.openTasks} note="Not marked done" icon={Activity} />
                    <SummaryCard label="Overdue" value={summary.overdueTasks} note="Open tasks past due" icon={Clock3} />
                    <SummaryCard label="Pending approvals" value={summary.pendingApprovals} note="Visible in your scope" icon={CircleCheck} />
                    <SummaryCard label="Failed runs" value={summary.failedWorkflowRuns + summary.failedAutomationRuns} note="Workflow and automation · 30 days" icon={AlertTriangle} />
                  </section>
                  <div className="intelligence-overview-grid">
                    <section className="workspace-card intelligence-panel">
                      <div className="intelligence-panel-heading"><div><h2>Open tasks by department</h2><p>Current active task records</p></div><Activity size={18} /></div>
                      <DepartmentBars departments={overview.departments} />
                    </section>
                    <section className="workspace-card intelligence-panel">
                      <div className="intelligence-panel-heading"><div><h2>Workforce workload</h2><p>Assigned open task counts</p></div><UsersRound size={18} /></div>
                      <WorkforceTable overview={overview} />
                      {overview.workforceAvailable && <Link className="text-link intelligence-panel-link" to="/intelligence/workforce">View workload details <ArrowRight size={14} /></Link>}
                    </section>
                  </div>
                </>}
                <section className="intelligence-findings-section">
                  <div className="intelligence-panel-heading"><div><h2>{view === "bottlenecks" ? "Current friction and queue signals" : view === "risks" ? "Reliability indicators" : "Evidence-backed signals"}</h2><p>Only findings supported by matching records appear here.</p></div></div>
                  {visibleFindings.length
                    ? <div className="intelligence-findings-grid">{visibleFindings.map((finding) => <FindingCard finding={finding} key={finding.id} />)}</div>
                    : <div className="workspace-empty intelligence-empty"><span className="empty-kicker">NO MATCHING SIGNALS</span><h2>No findings for this view.</h2><p>There are no current records meeting the documented signal rules in your authorized scope.</p></div>}
                </section>
              </>
            )}
    </AppShell>
  );
}
