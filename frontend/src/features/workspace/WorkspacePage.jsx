import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  BarChart3,
  CalendarDays,
  CheckSquare,
  CircleHelp,
  ClipboardCheck,
  Command,
  FolderKanban,
  GitBranch,
  Network,
  Orbit,
  Sparkles,
  Workflow,
} from "lucide-react";
import { Link, Navigate } from "react-router-dom";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { organizationApi } from "../organizations/organizationApi.js";
import { projectApi, taskApi } from "../operations/operationsApi.js";
import { workflowApi } from "../workflows/workflowsApi.js";
import { approvalsApi } from "../approvals/approvalsApi.js";
import { intelligenceApi } from "../intelligence/intelligenceApi.js";

function extractCount(payload, listKey) {
  if (!payload) return 0;
  if (typeof payload.pagination?.total === "number") return payload.pagination.total;
  const list = Array.isArray(payload.items) ? payload.items : payload[listKey];
  return Array.isArray(list) ? list.length : 0;
}

export function WorkspacePage() {
  const user = useSessionStore((state) => state.user);
  const organizations = useSessionStore((state) => state.organizations);
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const activeMembership = organizations.find((item) => item.id === organizationId);
  const permissions = useMemo(() => activeMembership?.permissions || [], [activeMembership]);

  const [organization, setOrganization] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [summary, setSummary] = useState({
    projectsCount: 0,
    tasksCount: 0,
    workflowsCount: 0,
    approvalsCount: 0,
    tasks: [],
    approvals: [],
    findings: [],
  });

  useEffect(() => {
    let active = true;
    if (!organizationId) {
      setLoading(false);
      setOrganization(null);
      setError("");
      return () => { active = false; };
    }

    setLoading(true);
    setError("");
    organizationApi.getCurrent(organizationId)
      .then((current) => {
        if (!active) return;
        setOrganization(current);
        const canProjects = permissions.includes("projects:read");
        const canTasks = permissions.includes("tasks:read");
        const canWorkflows = permissions.includes("workflows:read");
        const canApprovals = permissions.includes("approvals:read");
        const canIntelligence = permissions.includes("intelligence:read");

        return Promise.all([
          canProjects ? projectApi.list(organizationId, { limit: 6 }).catch(() => null) : Promise.resolve(null),
          canTasks ? taskApi.list(organizationId, { limit: 20 }).catch(() => null) : Promise.resolve(null),
          canWorkflows ? workflowApi.list(organizationId, { limit: 6 }).catch(() => null) : Promise.resolve(null),
          canApprovals ? approvalsApi.list(organizationId, { limit: 6 }).catch(() => null) : Promise.resolve(null),
          canIntelligence ? intelligenceApi.overview(organizationId).catch(() => null) : Promise.resolve(null),
        ]).then(([projRes, taskRes, wfRes, appRes, intelRes]) => {
          if (!active) return;
          const taskList = Array.isArray(taskRes?.items)
            ? taskRes.items
            : (Array.isArray(taskRes?.tasks) ? taskRes.tasks : []);
          const approvalList = Array.isArray(appRes?.requests) ? appRes.requests : [];
          const findingsList = Array.isArray(intelRes?.findings) ? intelRes.findings : [];
          setSummary({
            projectsCount: extractCount(projRes, "projects"),
            tasksCount: extractCount(taskRes, "tasks"),
            workflowsCount: extractCount(wfRes, "workflows"),
            approvalsCount: extractCount(appRes, "requests"),
            tasks: taskList,
            approvals: approvalList,
            findings: findingsList,
          });
        });
      })
      .catch((requestError) => { if (active) setError(getApiError(requestError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [organizationId, permissions, reloadKey]);

  const taskStatusChartData = useMemo(() => {
    if (!summary.tasks.length) return [];
    const counts = summary.tasks.reduce((acc, task) => {
      const key = (task.status || "todo").replace("_", " ");
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
    return Object.entries(counts).map(([status, count]) => ({ status, count }));
  }, [summary.tasks]);

  const quickActions = useMemo(() => {
    const items = [
      { to: "/projects", label: "Projects", icon: FolderKanban, permission: "projects:read" },
      { to: "/tasks", label: "Tasks", icon: CheckSquare, permission: "tasks:read" },
      { to: "/workflows", label: "Workflows", icon: GitBranch, permission: "workflows:read" },
      { to: "/approvals", label: "Approvals", icon: ClipboardCheck, permission: "approvals:read" },
      { to: "/process-mining", label: "Process mining", icon: Activity, permission: "intelligence:read" },
      { to: "/dependency-graph", label: "Dependency graph", icon: Network, permission: "intelligence:read" },
      { to: "/digital-twin", label: "Digital twin", icon: Orbit, permission: "intelligence:read" },
      { to: "/reports", label: "Reports", icon: BarChart3, permission: "intelligence:read" },
    ];
    return items.filter((item) => !item.permission || permissions.includes(item.permission));
  }, [permissions]);

  if (!organizationId && organizations.length) return <Navigate to="/onboarding" replace />;
  const needsSetup = organization?.onboardingState !== "complete";
  const todayLabel = new Date().toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

  return (
    <AppShell title="Overview">
      {loading ? (
        <div className="form-loading workspace-data-state" role="status">Loading organization workspace…</div>
      ) : error ? (
        <div className="workspace-empty">
          <p className="form-error" role="alert">{error}</p>
          <button className="button button-outline" type="button" onClick={() => setReloadKey((key) => key + 1)}>
            Reload workspace
          </button>
        </div>
      ) : organization ? (
        <>
          <div className="db-hero-banner">
            <div>
              <div className="eyebrow section-eyebrow">
                {organization.type === "college" ? "EDUCATIONAL INSTITUTION WORKSPACE" : "ENTERPRISE OPERATIONS WORKSPACE"}
              </div>
              <h1>Welcome back, {user?.displayName?.split(" ")[0] || "Member"}.</h1>
              <p className="db-hero-sub">
                {needsSetup
                  ? "Your organization is ready for its first setup."
                  : "Your operational workspace is ready."}
                {" "}· {organization.name} · {organization.settings?.timeZone || "UTC"}
              </p>
            </div>
            <div className="db-hero-meta">
              <span className="db-date-chip"><CalendarDays size={14} /> {todayLabel}</span>
              <span className="workspace-status">
                <span /> {organization.onboardingState.replace("_", " ").toUpperCase()}
              </span>
              {needsSetup && (
                <Link className="button button-primary" to="/onboarding">
                  Finish setup <ArrowRight size={14} />
                </Link>
              )}
            </div>
          </div>

          <div className="db-kpi-grid">
            <Link className="db-kpi-card" to="/projects">
              <div className="db-kpi-top">
                <span>Total Projects</span>
                <span className="db-kpi-icon"><FolderKanban size={16} /></span>
              </div>
              <div className="db-kpi-value">{summary.projectsCount}</div>
              <div className="db-kpi-foot">
                {permissions.includes("projects:read") ? "Persisted organization projects" : "Restricted by role"}
              </div>
            </Link>

            <Link className="db-kpi-card" to="/tasks">
              <div className="db-kpi-top">
                <span>Tracked Tasks</span>
                <span className="db-kpi-icon"><CheckSquare size={16} /></span>
              </div>
              <div className="db-kpi-value">{summary.tasksCount}</div>
              <div className="db-kpi-foot">
                {permissions.includes("tasks:read") ? "Authorized operational tasks" : "Restricted by role"}
              </div>
            </Link>

            <Link className="db-kpi-card" to="/workflows">
              <div className="db-kpi-top">
                <span>Workflows</span>
                <span className="db-kpi-icon"><Workflow size={16} /></span>
              </div>
              <div className="db-kpi-value">{summary.workflowsCount}</div>
              <div className="db-kpi-foot">
                {permissions.includes("workflows:read") ? "Configured process definitions" : "Restricted by role"}
              </div>
            </Link>

            <Link className="db-kpi-card" to="/approvals">
              <div className="db-kpi-top">
                <span>Approval Requests</span>
                <span className="db-kpi-icon"><ClipboardCheck size={16} /></span>
              </div>
              <div className="db-kpi-value">{summary.approvalsCount}</div>
              <div className="db-kpi-foot">
                {permissions.includes("approvals:read") ? "Active & historical requests" : "Restricted by role"}
              </div>
            </Link>
          </div>

          <div className="db-main-grid">
            <section className="db-card">
              <div className="db-card-head">
                <h2>Operational Overview</h2>
                <Link to="/tasks">View all tasks</Link>
              </div>
              {taskStatusChartData.length > 0 ? (
                <div style={{ width: "100%", height: 220 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={taskStatusChartData}>
                      <XAxis dataKey="status" stroke="var(--db-ink-muted)" fontSize={11} />
                      <YAxis allowDecimals={false} stroke="var(--db-ink-muted)" fontSize={11} />
                      <Tooltip />
                      <Bar dataKey="count" fill="var(--db-accent)" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="db-empty-inline">
                  <Command size={20} style={{ marginBottom: 6, color: "var(--db-accent)" }} />
                  <div>
                    As your team records projects, tasks, and workflows, this chart will reflect your real operational distribution.
                  </div>
                </div>
              )}

              <div className="db-card-head" style={{ marginTop: "1.25rem" }}>
                <h2>Quick Actions</h2>
                {permissions.includes("organization:read") && <Link to="/organization">Manage organization</Link>}
              </div>
              <div className="db-quick-actions">
                {quickActions.map(({ to, label, icon: Icon }) => (
                  <Link className="db-quick-tile" to={to} key={to}>
                    <Icon size={17} />
                    <span>{label}</span>
                  </Link>
                ))}
              </div>
            </section>

            <section className="db-card">
              <div className="db-card-head">
                <h2>Evidence-Backed Intelligence</h2>
                {permissions.includes("intelligence:read") && <Link to="/intelligence">Open suite</Link>}
              </div>
              {summary.findings.length > 0 ? (
                <ul className="db-list">
                  {summary.findings.slice(0, 4).map((finding) => (
                    <li className="db-list-item" key={finding.id || finding.title}>
                      <div>
                        <strong>{finding.title}</strong>
                        <small>{finding.summary || finding.description}</small>
                      </div>
                      <span className={`intelligence-severity severity-${finding.severity || "low"}`}>
                        {finding.severity || "info"}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="db-empty-inline">
                  <Sparkles size={18} style={{ marginBottom: 6, color: "var(--db-accent)" }} />
                  <div>No operational intelligence findings yet. Findings appear automatically as real records accumulate.</div>
                </div>
              )}

              <div className="db-card-head" style={{ marginTop: "1.25rem" }}>
                <h2>Recent Approvals</h2>
                {permissions.includes("approvals:read") && <Link to="/approvals">Approval inbox</Link>}
              </div>
              {summary.approvals.length > 0 ? (
                <ul className="db-list">
                  {summary.approvals.slice(0, 3).map((req) => (
                    <li className="db-list-item" key={req.id}>
                      <div>
                        <strong>{req.title}</strong>
                        <small>{req.entityType || "Request"} · {req.status}</small>
                      </div>
                      <span className={`status-pill ${req.status}`}>{req.status}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="db-empty-inline">
                  <CircleHelp size={18} style={{ marginBottom: 6, color: "var(--db-accent)" }} />
                  <div>No pending or recent approval requests in your scope.</div>
                </div>
              )}
            </section>
          </div>
        </>
      ) : (
        <div className="workspace-empty">
          <span className="empty-kicker">NO ORGANIZATION MEMBERSHIP</span>
          <h2>This account has no organization workspace.</h2>
          <p>Register an organization or ask its administrator to invite you.</p>
          <Link className="button button-primary workspace-cta" to="/register">Create an organization</Link>
        </div>
      )}
    </AppShell>
  );
}
