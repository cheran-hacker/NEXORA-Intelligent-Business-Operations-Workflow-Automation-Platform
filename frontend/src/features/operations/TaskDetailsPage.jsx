import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, LoaderCircle, Trash2 } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { taskApi } from "./operationsApi.js";
import { PaginationControls } from "./PaginationControls.jsx";

const STATUSES = ["todo", "in_progress", "blocked", "done"];

function displayDate(value) {
  return value ? new Date(value).toLocaleString() : "—";
}
 
function historyValue(value) {
  if (value == null || value === "") return "—";
  if (typeof value === "object" && value.displayName) return value.displayName;
  return String(value).replaceAll("_", " ");
}

export function TaskDetailsPage() {
  const { taskId } = useParams();
  const navigate = useNavigate();
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const organization = useSessionStore((state) => state.organizations.find((item) => item.id === organizationId));
  const permissions = organization?.permissions || [];
  const canManage = permissions.includes("projects:manage");
  const canUpdate = permissions.includes("tasks:manage");
  const [detail, setDetail] = useState(null);
  const [candidateTasks, setCandidateTasks] = useState([]);
  const [selectedDepId, setSelectedDepId] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setDetail(await taskApi.get(organizationId, taskId, { page, limit: 20 }));
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [organizationId, taskId, page]);

  useEffect(() => { void load(); }, [load, reloadKey]);

  useEffect(() => {
    let active = true;
    if (!organizationId || !canManage || typeof taskApi.list !== "function") return;
    taskApi.list(organizationId, { limit: 50 })
      .then((res) => {
        if (active) setCandidateTasks((res?.items || []).filter((item) => item._id !== taskId));
      })
      .catch(() => {});
    return () => { active = false; };
  }, [organizationId, canManage, taskId]);

  async function updateDependencies(nextIds) {
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      await taskApi.update(organizationId, taskId, { dependsOnTaskIds: nextIds });
      setSuccess("Task dependencies updated.");
      setSelectedDepId("");
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(status) {
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      await taskApi.update(organizationId, taskId, { status });
      setSuccess(`Task status changed to ${status.replace("_", " ")}.`);
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function archive() {
    if (!window.confirm(`Archive "${detail.task.title}"? Its history will be retained.`)) return;
    setError("");
    setSaving(true);
    try {
      await taskApi.archive(organizationId, taskId);
      navigate("/tasks", { replace: true });
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  return <AppShell title="Task details">
    {loading ? <div className="table-state" role="status"><LoaderCircle className="spin" size={18} /> Loading task details…</div>
      : error && !detail ? <div className="workspace-empty"><p className="form-error" role="alert">{error}</p><button className="button button-outline" type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button></div>
        : detail && <>
          <div className="task-detail-back"><Link className="back-link" to="/tasks"><ArrowLeft size={14} /> Back to tasks</Link></div>
          <div className="workspace-title-row"><div><div className="eyebrow section-eyebrow">TASK HISTORY</div><h1>{detail.task.title}</h1></div><span className={`status-pill ${detail.task.status}`}>{detail.task.status.replace("_", " ")}</span></div>
          <p className="module-intro">{detail.task.description || "No description provided."}</p>
          <section className="task-detail-grid">
            <article className="task-detail-card">
              <h2>Task details</h2>
              <dl className="task-metadata">
                <div><dt>Project</dt><dd>{detail.task.projectId?.name || "—"}</dd></div>
                <div><dt>Department</dt><dd>{detail.task.departmentId?.name || "—"}</dd></div>
                <div><dt>Assigned to</dt><dd>{detail.task.assignedToMembershipId?.userId?.displayName || "Unassigned"}</dd></div>
                <div><dt>Priority</dt><dd><span className={`priority-pill ${detail.task.priority}`}>{detail.task.priority}</span></dd></div>
                <div><dt>Due date</dt><dd>{displayDate(detail.task.dueDate)}</dd></div>
                <div><dt>Completed</dt><dd>{displayDate(detail.task.completedAt)}</dd></div>
                <div><dt>Prerequisites</dt><dd>{detail.task.dependsOnTaskIds?.length ? `${detail.task.dependsOnTaskIds.length} linked task(s)` : "None"}</dd></div>
              </dl>
              {canManage && candidateTasks.length > 0 && (
                <div className="task-status-control">
                  <label className="field-label" htmlFor="detail-task-dependency">Add prerequisite task</label>
                  <div className="d-flex gap-2">
                    <select id="detail-task-dependency" disabled={saving} value={selectedDepId} onChange={(e) => setSelectedDepId(e.target.value)}>
                      <option value="">Choose a task…</option>
                      {candidateTasks
                        .filter((c) => !(detail.task.dependsOnTaskIds || []).map(String).includes(String(c._id)))
                        .map((c) => <option key={c._id} value={c._id}>{c.title}</option>)}
                    </select>
                    <button
                      type="button"
                      className="button button-outline"
                      disabled={saving || !selectedDepId}
                      onClick={() => void updateDependencies([...(detail.task.dependsOnTaskIds || []).map(String), selectedDepId])}
                    >
                      Link
                    </button>
                  </div>
                </div>
              )}
              {canUpdate && <div className="task-status-control"><label className="field-label" htmlFor="detail-task-status">Update status</label><select id="detail-task-status" disabled={saving} value={detail.task.status} onChange={(event) => void updateStatus(event.target.value)}>{STATUSES.map((status) => <option key={status} value={status}>{status.replace("_", " ")}</option>)}</select></div>}
              {canManage && <button className="button button-outline danger-action" type="button" disabled={saving} onClick={() => void archive()}><Trash2 size={14} />Archive task</button>}
              {error && <p className="form-error" role="alert">{error}</p>}
              {success && <p className="form-success" role="status">{success}</p>}
            </article>
            <article className="task-detail-card">
              <div className="task-history-heading"><span><h2>History</h2><small>Recorded changes for this task</small></span><span className="workspace-status">{detail.history.pagination.total} EVENTS</span></div>
              {detail.history.items.length === 0 ? <div className="table-state">No task history is available.</div> : <ol className="task-history-list">{detail.history.items.map((entry) => <li key={entry._id}><span className="history-marker" /><div className="history-event"><strong>{entry.action.replaceAll("_", " ")}</strong><small>{entry.actorMembershipId?.userId?.displayName || "Organization member"} · {displayDate(entry.createdAt)}</small>{entry.changes.map((change, index) => <p key={`${change.field}-${index}`}><span>{change.field.replaceAll("_", " ")}</span> {historyValue(change.from)} → {historyValue(change.to)}</p>)}</div></li>)}</ol>}
              <PaginationControls pagination={detail.history.pagination} onPageChange={setPage} />
            </article>
          </section>
        </>}
  </AppShell>;
}
