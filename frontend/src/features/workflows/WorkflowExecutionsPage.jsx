import { useCallback, useEffect, useState } from "react";
import { Activity, ArrowLeft, CircleAlert, LoaderCircle, RotateCw } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { PaginationControls } from "../operations/PaginationControls.jsx";
import { workflowApi } from "./workflowsApi.js";

function displayDate(value) {
  return value ? new Date(value).toLocaleString() : "—";
}

function executionName(execution) {
  return execution.triggeredByMembershipId?.userId?.displayName
    || execution.triggeredByMembershipId?.userId?.email
    || "Organization member";
}

export function WorkflowExecutionsPage() {
  const { workflowId, executionId } = useParams();
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const organization = useSessionStore((state) => state.organizations.find((item) => item.id === organizationId));
  const canExecute = organization?.permissions?.includes("workflows:execute");
  const [workflow, setWorkflow] = useState(null);
  const [executions, setExecutions] = useState([]);
  const [selectedExecution, setSelectedExecution] = useState(null);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [details, result, execution] = await Promise.all([
        workflowApi.get(organizationId, workflowId),
        workflowApi.executions(organizationId, workflowId, { page, limit: 20 }),
        executionId ? workflowApi.getExecution(organizationId, executionId) : Promise.resolve(null),
      ]);
      setWorkflow(details.workflow);
      setExecutions(result.items);
      setPagination(result.pagination);
      setSelectedExecution(execution);
    } catch (requestError) {
      setLoadError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [organizationId, workflowId, executionId, page]);

  useEffect(() => { void load(); }, [load, reloadKey]);

  async function retry() {
    if (!selectedExecution) return;
    setRetrying(true);
    setActionError("");
    try {
      await workflowApi.retryExecution(organizationId, selectedExecution._id);
      await load();
    } catch (requestError) {
      setActionError(getApiError(requestError));
    } finally {
      setRetrying(false);
    }
  }

  return <AppShell title="Workflow executions">
    {loading ? <div className="table-state" role="status"><LoaderCircle className="spin" size={18} /> Loading workflow executions…</div>
      : loadError ? <div className="table-state error-state" role="alert">{loadError}<Link className="button button-outline" to="/workflows">Back to workflows</Link><button className="button button-outline" type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button></div>
        : <div className="workflow-executions-page">
          <Link className="back-link" to="/workflows"><ArrowLeft size={14} /> {workflow?.name || "Workflow"}</Link>
          <div className="workspace-title-row">
            <div><div className="eyebrow section-eyebrow">PERSISTED RUN HISTORY</div><h1>{executionId ? "Execution details" : "Workflow executions"}</h1></div>
            <span className="workspace-status">{pagination?.total ?? executions.length} RUNS</span>
          </div>
          <p className="module-intro">{workflow?.name} · Published versions and execution outcomes are retained for audit and troubleshooting.</p>
          {executionId && selectedExecution && <section className="workflow-execution-detail operation-panel">
            <div className="workflow-execution-detail-heading">
              <div><span className={`status-pill ${selectedExecution.executionStatus}`}>{selectedExecution.executionStatus}</span><strong>Version {selectedExecution.workflowVersionId?.version || "—"}</strong></div>
              {canExecute && selectedExecution.executionStatus === "failed" && selectedExecution.errorDetails?.retryable
                && <button className="button button-outline" type="button" disabled={retrying} onClick={() => void retry()}>{retrying ? <LoaderCircle className="spin" size={14} /> : <RotateCw size={14} />}Retry execution</button>}
            </div>
            {actionError && <p className="form-error" role="alert">{actionError}</p>}
            <dl className="workflow-execution-metadata">
              <div><dt>Started</dt><dd>{displayDate(selectedExecution.startedAt)}</dd></div>
              <div><dt>Completed</dt><dd>{displayDate(selectedExecution.completedAt)}</dd></div>
              <div><dt>Triggered by</dt><dd>{executionName(selectedExecution)}</dd></div>
              <div><dt>Current node</dt><dd>{selectedExecution.currentNodeId || "—"}</dd></div>
            </dl>
            {selectedExecution.errorDetails?.message && <div className="workflow-run-error" role="alert">
              <CircleAlert size={16} /><span><strong>{selectedExecution.errorDetails.code}</strong><small>{selectedExecution.errorDetails.message}</small></span>
            </div>}
            <h2>Node execution history</h2>
            {selectedExecution.nodeExecutionHistory?.length
              ? <ol className="workflow-run-history">{selectedExecution.nodeExecutionHistory.map((entry, index) => <li className={entry.status} key={`${entry.nodeId}-${index}`}>
                <span className="workflow-run-step-index">{index + 1}</span>
                <span className="workflow-run-copy"><strong>{entry.nodeId} <small>{entry.nodeType} · attempt {entry.attempt || 1}</small></strong><span className={`status-pill ${entry.status}`}>{entry.status}</span>
                  {entry.result?.taskId && <Link to={`/tasks/${entry.result.taskId}`}>View created task</Link>}
                  {entry.error?.message && <small className="form-error">{entry.error.message}</small>}
                  <small>{displayDate(entry.startedAt)}{entry.completedAt ? ` · ${displayDate(entry.completedAt)}` : ""}</small>
                </span>
              </li>)}</ol>
              : <div className="table-state">No node execution records are available.</div>}
            <Link className="button button-outline workflow-back-to-runs" to={`/workflows/${workflowId}/executions`}>All workflow runs</Link>
          </section>}
          <section className="operation-panel workflow-runs-panel">
            <div className="workflow-panel-title"><strong>Execution history</strong><small>Actual saved runs only</small></div>
            {executions.length
              ? <div className="table-scroll"><table className="data-table">
                <thead><tr><th>Status</th><th>Version</th><th>Started</th><th>Completed</th><th>Triggered by</th><th>Current node</th><th>Details</th></tr></thead>
                <tbody>{executions.map((execution) => <tr key={execution._id}>
                  <td><span className={`status-pill ${execution.executionStatus}`}>{execution.executionStatus}</span></td>
                  <td>v{execution.workflowVersionId?.version || "—"}</td>
                  <td>{displayDate(execution.startedAt)}</td><td>{displayDate(execution.completedAt)}</td>
                  <td>{executionName(execution)}</td><td>{execution.currentNodeId || "—"}</td>
                  <td><Link className="back-link" to={`/workflows/${workflowId}/executions/${execution._id}`}>View details</Link></td>
                </tr>)}</tbody>
              </table></div>
              : <div className="table-state"><Activity size={21} /><strong>No workflow executions yet.</strong><span>When an authorized member runs a published version, its persisted progress will appear here.</span></div>}
            <PaginationControls pagination={pagination} onPageChange={setPage} />
          </section>
        </div>}
  </AppShell>;
}
