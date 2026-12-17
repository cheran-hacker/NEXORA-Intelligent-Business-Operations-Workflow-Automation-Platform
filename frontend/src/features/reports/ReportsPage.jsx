import { useCallback, useEffect, useState } from "react";
import { BarChart3, Download, RotateCw } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { intelligenceApi } from "../intelligence/intelligenceApi.js";

const METRICS = [
  ["Open tasks", "openTasks", "Currently not marked done"],
  ["Overdue tasks", "overdueTasks", "Open and past due"],
  ["Pending approvals", "pendingApprovals", "Visible in your scope"],
  ["Failed workflow runs", "failedWorkflowRuns", "Recorded in the last 30 days", "workflowFailuresAvailable"],
  ["Failed automation runs", "failedAutomationRuns", "Recorded in the last 30 days", "automationFailuresAvailable"],
];

export function csvCell(value) {
  const text = String(value ?? "");
  const safeText = /^[\s\u0000-\u001f]/u.test(text) || /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replaceAll('"', '""')}"`;
}

function downloadReport(report) {
  const rows = [
    ["NEXORA operational snapshot", new Date(report.generatedAt).toISOString()],
    ["Metric", "Count"],
    ...METRICS.map(([label, key, , access]) => [label, access && !report[access] ? "Restricted" : report.summary[key]]),
    [],
    ["Department", "Open tasks", "Overdue tasks", "Stale tasks", "Unassigned tasks", "Pending approvals", "Failed workflow runs", "Failed automation runs"],
    ...report.departments.map((department) => [
      department.name,
      department.openTasks,
      department.overdueTasks,
      department.staleTasks,
      department.unassignedTasks,
      department.pendingApprovals,
      report.workflowFailuresAvailable ? department.failedWorkflowRuns : "Restricted",
      report.automationFailuresAvailable ? department.failedAutomationRuns : "Restricted",
    ]),
  ];
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `nexora-operations-${new Date(report.generatedAt).toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    if (!organizationId) {
      setReport(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      setReport(await intelligenceApi.report(organizationId));
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => { void load(); }, [load, reloadKey]);

  return (
    <AppShell title="Reports & analytics">
      <div className="workspace-title-row">
        <div><div className="eyebrow section-eyebrow">OPERATIONAL REPORTING</div><h1>Reports & analytics</h1></div>
        {report && <div className="report-actions">
          <span className="workspace-status">SNAPSHOT · {new Date(report.generatedAt).toLocaleString()}</span>
          <button className="button button-outline" type="button" onClick={() => downloadReport(report)}><Download size={14} /> Export CSV</button>
          <button className="button button-outline" type="button" disabled={loading} onClick={() => setReloadKey((key) => key + 1)} aria-label="Refresh report"><RotateCw size={14} /></button>
        </div>}
      </div>
      <p className="module-intro">A live snapshot of records visible to your membership. Task counts are current; run failures cover the last 30 days. This report does not imply historical trends or performance scores.</p>
      {loading ? <div className="table-state" role="status">Preparing your operational report…</div>
        : error ? <div className="workspace-empty"><p className="form-error" role="alert">{error}</p><button className="button button-outline" type="button" onClick={() => setReloadKey((key) => key + 1)}><RotateCw size={14} /> Retry</button></div>
          : !report ? <div className="table-state">Select an organization to prepare a report.</div>
            : <>
              <section className="report-metrics" aria-label="Operational metrics">
                {METRICS.map(([label, key, note, access]) => (
                  <article className="workspace-card report-metric" key={key}>
                    <span>{label}</span><strong>{access && !report[access] ? "Restricted" : report.summary[key]}</strong>
                    <small>{access && !report[access] ? "Not available for your role" : note}</small>
                  </article>
                ))}
              </section>
              <section className="workspace-card report-panel">
                <div className="report-panel-heading"><span className="module-icon"><BarChart3 size={17} /></span><div><h2>Department snapshot</h2><p>Counts include records in your authorized department scope.</p></div></div>
                {report.departments.length ? (
                  <div className="table-scroll"><table className="data-table">
                    <thead><tr><th>Department</th><th>Open</th><th>Overdue</th><th>Stale</th><th>Unassigned</th><th>Approvals</th><th>Workflow failures</th><th>Automation failures</th></tr></thead>
                    <tbody>{report.departments.map((department) => <tr key={department.id}>
                      <td><strong>{department.name}</strong></td><td>{department.openTasks}</td><td>{department.overdueTasks}</td>
                      <td>{department.staleTasks}</td><td>{department.unassignedTasks}</td><td>{department.pendingApprovals}</td>
                      <td>{report.workflowFailuresAvailable ? department.failedWorkflowRuns : "Restricted"}</td>
                      <td>{report.automationFailuresAvailable ? department.failedAutomationRuns : "Restricted"}</td>
                    </tr>)}</tbody>
                  </table></div>
                ) : <div className="table-state">No departments are available in your current scope.</div>}
              </section>
              <section className="report-signals">
                <div className="report-panel-heading"><span className="module-icon"><BarChart3 size={17} /></span><div><h2>Evidence-backed signals</h2><p>Only current findings supported by matching records appear.</p></div></div>
                {report.findings.length ? <div className="report-finding-list">{report.findings.map((finding) => (
                  <article className="workspace-card report-finding" key={finding.id}>
                    <div><h3>{finding.title}</h3><p>{finding.description}</p></div>
                    <strong>{finding.count}</strong>
                    <small>{finding.recommendation}</small>
                  </article>
                ))}</div> : <div className="workspace-empty"><h2>No current findings</h2><p>There are no records meeting the documented signal rules in your authorized scope.</p></div>}
              </section>
            </>}
    </AppShell>
  );
}
