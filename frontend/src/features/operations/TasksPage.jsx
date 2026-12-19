import { useCallback, useEffect, useState } from "react";
import { CirclePlus, Kanban, List, ListChecks, LoaderCircle, Search, Trash2 } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { peopleApi, projectApi, taskApi } from "./operationsApi.js";
import { PaginationControls } from "./PaginationControls.jsx";

const STATUSES = ["todo", "in_progress", "blocked", "done"];
const PRIORITIES = ["low", "medium", "high", "urgent"];
const EMPTY_FORM = { projectId: "", title: "", description: "", priority: "medium", dueDate: "", assignedToMembershipId: "" };

function displayDate(value) {
  return value ? new Date(value).toLocaleDateString() : "—";
}

export function TasksPage() {
  const [searchParams] = useSearchParams();
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const organization = useSessionStore((state) => state.organizations.find((item) => item.id === organizationId));
  const permissions = organization?.permissions || [];
  const canCreate = permissions.includes("projects:manage");
  const [tasks, setTasks] = useState([]);
  const [projects, setProjects] = useState([]);
  const [members, setMembers] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [projectFilter, setProjectFilter] = useState(searchParams.get("projectId") || "");
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [form, setForm] = useState({ ...EMPTY_FORM, projectId: searchParams.get("projectId") || "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [success, setSuccess] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [viewMode, setViewMode] = useState("list");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const filters = {
        page,
        limit: 20,
        ...(projectFilter ? { projectId: projectFilter } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(priorityFilter ? { priority: priorityFilter } : {}),
        ...(search ? { search } : {}),
      };
      const [taskResult, projectResult, memberResult] = await Promise.all([
        taskApi.list(organizationId, filters),
        projectApi.list(organizationId, { page: 1, limit: 100 }),
        canCreate ? peopleApi.list(organizationId, { page: 1, limit: 100 }) : Promise.resolve({ items: [] }),
      ]);
      setTasks(taskResult.items);
      setPagination(taskResult.pagination);
      setProjects(projectResult.items);
      setMembers(memberResult.items);
    } catch (requestError) {
      setLoadError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [organizationId, page, projectFilter, statusFilter, priorityFilter, search, canCreate]);

  useEffect(() => { void load(); }, [load, reloadKey]);
  const selectedProject = projects.find((project) => project._id === form.projectId);
  const assignees = members.filter((member) => selectedProject
    && member.status === "active"
    && (member.departmentIds || []).some((department) => String(department._id) === String(selectedProject.departmentId?._id || selectedProject.departmentId)));

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      await taskApi.create(organizationId, {
        ...form,
        dueDate: form.dueDate || null,
        assignedToMembershipId: form.assignedToMembershipId || null,
      });
      setForm({ ...EMPTY_FORM, projectId: projectFilter });
      setSuccess("Task created.");
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(task, status) {
    setError("");
    setSuccess("");
    try {
      await taskApi.update(organizationId, task._id, { status });
      setSuccess(`“${task.title}” is now ${status.replace("_", " ")}.`);
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  async function archive(task) {
    if (!window.confirm(`Archive "${task.title}"? Its history will be retained.`)) return;
    setError("");
    setSuccess("");
    try {
      await taskApi.archive(organizationId, task._id);
      setSuccess(`“${task.title}” was archived.`);
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  return <AppShell title="Tasks">
    <div className="workspace-title-row">
      <div><div className="eyebrow section-eyebrow">WORK TRACKING</div><h1>Tasks</h1></div>
      <div className="d-flex align-items-center gap-2 flex-wrap">
        <div className="db-view-toggle" role="group" aria-label="Task view mode">
          <button type="button" aria-pressed={viewMode === "list"} onClick={() => setViewMode("list")}><List size={14} /> List</button>
          <button type="button" aria-pressed={viewMode === "board"} onClick={() => setViewMode("board")}><Kanban size={14} /> Board</button>
        </div>
        <span className="workspace-status">{pagination?.total ?? tasks.length} TASKS</span>
      </div>
    </div>
    <p className="module-intro">Track assignments, priorities and due dates. Members see only tasks assigned to them; managers see authorized department work.</p>
    <section className="operation-panel">
      {canCreate && <form className="operation-form" onSubmit={submit}>
        <div className="operation-form-heading"><ListChecks size={17} /><strong>Create a task</strong></div>
        <div className="operation-form-grid">
          <div><label className="field-label" htmlFor="task-project">Project</label><select id="task-project" required value={form.projectId} onChange={(event) => setForm({ ...form, projectId: event.target.value, assignedToMembershipId: "" })}><option value="">Choose project</option>{projects.map((project) => <option value={project._id} key={project._id}>{project.name} · {project.departmentId?.name}</option>)}</select></div>
          <div><label className="field-label" htmlFor="task-assignee">Assignee</label><select id="task-assignee" value={form.assignedToMembershipId} onChange={(event) => setForm({ ...form, assignedToMembershipId: event.target.value })}><option value="">Unassigned</option>{assignees.map((member) => <option key={member._id} value={member._id}>{member.userId?.displayName || member.userId?.email}</option>)}</select></div>
          <div><label className="field-label" htmlFor="task-title">Title</label><input id="task-title" required minLength={2} maxLength={180} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></div>
          <div><label className="field-label" htmlFor="task-priority">Priority</label><select id="task-priority" value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}>{PRIORITIES.map((value) => <option key={value} value={value}>{value}</option>)}</select></div>
          <div className="operation-field-wide"><label className="field-label" htmlFor="task-description">Description</label><textarea id="task-description" maxLength={3000} rows={2} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></div>
          <div><label className="field-label" htmlFor="task-due">Due date</label><input id="task-due" type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} /></div>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {success && <p className="form-success" role="status">{success}</p>}
        <button className="button button-primary" type="submit" disabled={saving || !projects.length}>{saving ? <><LoaderCircle className="spin" size={15} /> Saving…</> : <><CirclePlus size={15} />Create task</>}</button>
      </form>}
      <form className="operation-search" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(searchInput.trim()); }}>
        <label className="visually-hidden" htmlFor="task-search">Search tasks</label><Search size={16} /><input id="task-search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search task title or description" />
        <select aria-label="Filter by project" value={projectFilter} onChange={(event) => { setPage(1); setProjectFilter(event.target.value); }}><option value="">All projects</option>{projects.map((project) => <option key={project._id} value={project._id}>{project.name}</option>)}</select>
        <select aria-label="Filter task status" value={statusFilter} onChange={(event) => { setPage(1); setStatusFilter(event.target.value); }}><option value="">All statuses</option>{STATUSES.map((value) => <option key={value} value={value}>{value.replace("_", " ")}</option>)}</select>
        <select aria-label="Filter task priority" value={priorityFilter} onChange={(event) => { setPage(1); setPriorityFilter(event.target.value); }}><option value="">All priorities</option>{PRIORITIES.map((value) => <option key={value} value={value}>{value}</option>)}</select>
        <button className="button button-outline" type="submit">Search</button>
      </form>
      {error && !canCreate && <p className="form-error" role="alert">{error}</p>}
      {loading ? <div className="table-state" role="status"><LoaderCircle className="spin" size={18} /> Loading tasks…</div>
        : loadError ? <div className="table-state error-state" role="alert">{loadError}<button className="button button-outline" type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button></div>
          : viewMode === "board" ? (
            tasks.length === 0 ? (
              <div className="table-state"><ListChecks size={21} /><strong>{search || projectFilter || statusFilter || priorityFilter ? "No tasks match these filters." : "No assigned tasks yet."}</strong><span>Tasks will appear when work is recorded in your authorized scope.</span></div>
            ) : (
              <div className="db-kanban-grid">
                {STATUSES.map((colStatus) => {
                  const colTasks = tasks.filter((t) => t.status === colStatus);
                  return (
                    <div className="db-kanban-col" key={colStatus}>
                      <div className="db-kanban-col-head">
                        <span>{colStatus.replace("_", " ")}</span>
                        <span>{colTasks.length}</span>
                      </div>
                      {colTasks.map((task) => (
                        <article className="db-kanban-card" key={task._id}>
                          <div className="d-flex justify-content-between align-items-center gap-2">
                            <span className={`priority-pill ${task.priority}`}>{task.priority}</span>
                            <small>{displayDate(task.dueDate)}</small>
                          </div>
                          <strong>{task.title}</strong>
                          <small>{task.projectId?.name || "—"} · {task.assignedToMembershipId?.userId?.displayName || "Unassigned"}</small>
                          <div className="d-flex justify-content-between align-items-center gap-2 mt-1">
                            <select aria-label={`Status for ${task.title}`} value={task.status} onChange={(event) => void updateStatus(task, event.target.value)} style={{ fontSize: "0.75rem", padding: "0.2rem 0.4rem", borderRadius: 7 }}>
                              {STATUSES.map((value) => <option key={value} value={value}>{value.replace("_", " ")}</option>)}
                            </select>
                            <Link className="back-link mt-0" to={`/tasks/${task._id}`}>Details</Link>
                          </div>
                        </article>
                      ))}
                    </div>
                  );
                })}
              </div>
            )
          ) : <div className="table-scroll"><table className="data-table"><thead><tr><th>Task</th><th>Project</th><th>Department</th><th>Assignee</th><th>Priority</th><th>Status</th><th>Due</th><th>History</th>{canCreate && <th>Actions</th>}</tr></thead><tbody>
            {tasks.map((task) => <tr key={task._id}>
              <td><strong>{task.title}</strong><small>{task.description || "No description"}</small></td>
              <td>{task.projectId?.name || "—"}</td><td>{task.departmentId?.name || "—"}</td>
              <td>{task.assignedToMembershipId?.userId?.displayName || "Unassigned"}</td>
              <td><span className={`priority-pill ${task.priority}`}>{task.priority}</span></td>
              <td><select aria-label={`Status for ${task.title}`} value={task.status} onChange={(event) => void updateStatus(task, event.target.value)}>{STATUSES.map((value) => <option key={value} value={value}>{value.replace("_", " ")}</option>)}</select></td>
              <td>{displayDate(task.dueDate)}</td>
              <td><Link className="back-link" to={`/tasks/${task._id}`}>Details</Link></td>
              {canCreate && <td><button className="icon-button danger-action" type="button" aria-label={`Archive ${task.title}`} onClick={() => void archive(task)}><Trash2 size={14} /></button></td>}
            </tr>)}
            {tasks.length === 0 && <tr><td colSpan={canCreate ? 9 : 8}><div className="table-state"><ListChecks size={21} /><strong>{search || projectFilter || statusFilter || priorityFilter ? "No tasks match these filters." : "No assigned tasks yet."}</strong><span>Tasks will appear when work is recorded in your authorized scope.</span></div></td></tr>}
          </tbody></table></div>}
      {!loading && !loadError && <PaginationControls pagination={pagination} onPageChange={setPage} />}
    </section>
  </AppShell>;
}
