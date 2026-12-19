import { useCallback, useEffect, useState } from "react";
import { CirclePlus, FolderKanban, LayoutGrid, List, LoaderCircle, Pencil, Search, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { departmentApi, projectApi } from "./operationsApi.js";
import { PaginationControls } from "./PaginationControls.jsx";

const EMPTY_FORM = { name: "", description: "", departmentId: "", status: "planned", startDate: "", dueDate: "" };
const STATUSES = ["planned", "in_progress", "on_hold", "completed"];

function displayDate(value) {
  return value ? new Date(value).toLocaleDateString() : "—";
}

export function ProjectsPage() {
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const organization = useSessionStore((state) => state.organizations.find((item) => item.id === organizationId));
  const permissions = organization?.permissions || [];
  const canManage = permissions.includes("projects:manage");
  const [projects, setProjects] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [status, setStatus] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [success, setSuccess] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [viewMode, setViewMode] = useState("table");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [result, departmentResult] = await Promise.all([
        projectApi.list(organizationId, { page, limit: 20, search, status }),
        departmentApi.list(organizationId, { page: 1, limit: 100 }),
      ]);
      setProjects(result.items);
      setPagination(result.pagination);
      setDepartments(departmentResult.items);
    } catch (requestError) {
      setLoadError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [organizationId, page, search, status]);

  useEffect(() => { void load(); }, [load, reloadKey]);

  function edit(project) {
    setEditingId(project._id);
    setForm({
      name: project.name,
      description: project.description || "",
      departmentId: project.departmentId?._id || project.departmentId || "",
      status: project.status,
      startDate: project.startDate ? new Date(project.startDate).toISOString().slice(0, 10) : "",
      dueDate: project.dueDate ? new Date(project.dueDate).toISOString().slice(0, 10) : "",
    });
    setSuccess("");
  }

  function reset() {
    setEditingId("");
    setForm(EMPTY_FORM);
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");
    const values = {
      ...form,
      startDate: form.startDate || null,
      dueDate: form.dueDate || null,
    };
    try {
      if (editingId) {
        await projectApi.update(organizationId, editingId, values);
        setSuccess("Project updated.");
      } else {
        await projectApi.create(organizationId, values);
        setSuccess("Project created.");
      }
      reset();
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function archive(project) {
    if (!window.confirm(`Archive "${project.name}"? Projects with active tasks cannot be archived.`)) return;
    setError("");
    setSuccess("");
    try {
      await projectApi.archive(organizationId, project._id);
      setSuccess(`${project.name} was archived.`);
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  return <AppShell title="Projects">
    <div className="workspace-title-row">
      <div><div className="eyebrow section-eyebrow">PROJECT DELIVERY</div><h1>Projects</h1></div>
      <div className="d-flex align-items-center gap-2 flex-wrap">
        <div className="db-view-toggle" role="group" aria-label="Project view mode">
          <button type="button" aria-pressed={viewMode === "table"} onClick={() => setViewMode("table")}><List size={14} /> Table</button>
          <button type="button" aria-pressed={viewMode === "cards"} onClick={() => setViewMode("cards")}><LayoutGrid size={14} /> Cards</button>
        </div>
        <span className="workspace-status">{pagination?.total ?? projects.length} PROJECTS</span>
      </div>
    </div>
    <p className="module-intro">Track work by department. Project visibility and management follow your organization role and department scope.</p>
    <section className="operation-panel">
      {canManage && <form className="operation-form" onSubmit={submit}>
        <div className="operation-form-heading"><FolderKanban size={17} /><strong>{editingId ? "Edit project" : "Create a project"}</strong></div>
        <div className="operation-form-grid">
          <div><label className="field-label" htmlFor="project-name">Project name</label><input id="project-name" required minLength={2} maxLength={160} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></div>
          <div><label className="field-label" htmlFor="project-department">Department</label><select id="project-department" required value={form.departmentId} onChange={(event) => setForm({ ...form, departmentId: event.target.value })}><option value="">Choose department</option>{departments.map((department) => <option value={department._id} key={department._id}>{department.name}</option>)}</select></div>
          <div className="operation-field-wide"><label className="field-label" htmlFor="project-description">Description</label><textarea id="project-description" maxLength={2000} rows={2} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></div>
          <div><label className="field-label" htmlFor="project-status">Status</label><select id="project-status" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>{STATUSES.map((value) => <option key={value} value={value}>{value.replace("_", " ")}</option>)}</select></div>
          <div><label className="field-label" htmlFor="project-start">Start date</label><input id="project-start" type="date" value={form.startDate} onChange={(event) => setForm({ ...form, startDate: event.target.value })} /></div>
          <div><label className="field-label" htmlFor="project-due">Due date</label><input id="project-due" type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} /></div>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {success && <p className="form-success" role="status">{success}</p>}
        <div className="operation-form-actions"><button className="button button-primary" type="submit" disabled={saving}>{saving ? <><LoaderCircle className="spin" size={15} /> Saving…</> : <>{editingId ? "Save project" : "Create project"} <CirclePlus size={15} /></>}</button>{editingId && <button className="button button-outline" type="button" onClick={reset}>Cancel</button>}</div>
      </form>}
      <form className="operation-search" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(searchInput.trim()); }}><label className="visually-hidden" htmlFor="project-search">Search projects</label><Search size={16} /><input id="project-search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search projects" /><select aria-label="Filter project status" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}><option value="">All statuses</option>{STATUSES.map((value) => <option key={value} value={value}>{value.replace("_", " ")}</option>)}</select><button className="button button-outline" type="submit">Search</button></form>
      {loading ? <div className="table-state" role="status"><LoaderCircle className="spin" size={18} /> Loading projects…</div>
        : loadError ? <div className="table-state error-state" role="alert">{loadError}<button className="button button-outline" type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button></div>
          : viewMode === "cards" ? (
            projects.length === 0 ? (
              <div className="table-state"><FolderKanban size={21} /><strong>{search || status ? "No projects match these filters." : "No projects in your scope yet."}</strong><span>Projects appear here once they are created for a department.</span></div>
            ) : (
              <div className="db-cards-grid">
                {projects.map((project) => (
                  <article className="db-entity-card" key={project._id}>
                    <div className="db-entity-card-head">
                      <h3>{project.name}</h3>
                      <span className={`status-pill ${project.status}`}>{project.status.replace("_", " ")}</span>
                    </div>
                    <p>{project.description || "No description"}</p>
                    <div className="db-entity-card-meta">
                      <span>Dept: {project.departmentId?.name || "—"}</span>
                      <span>Due: {displayDate(project.dueDate)}</span>
                    </div>
                    <div className="db-entity-card-foot">
                      <Link className="back-link mt-0" to={`/tasks?projectId=${project._id}`}>View tasks</Link>
                      {canManage && (
                        <div className="table-actions">
                          <button className="icon-button" aria-label={`Edit ${project.name}`} type="button" onClick={() => edit(project)}><Pencil size={14} /></button>
                          <button className="icon-button danger-action" aria-label={`Archive ${project.name}`} type="button" onClick={() => void archive(project)}><Trash2 size={14} /></button>
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )
          ) : <div className="table-scroll"><table className="data-table"><thead><tr><th>Project</th><th>Department</th><th>Status</th><th>Start</th><th>Due</th><th>Updated</th><th>Tasks</th>{canManage && <th>Actions</th>}</tr></thead><tbody>
            {projects.map((project) => <tr key={project._id}>
              <td><strong>{project.name}</strong><small>{project.description || "No description"}</small></td>
              <td>{project.departmentId?.name || "—"}</td>
              <td><span className={`status-pill ${project.status}`}>{project.status.replace("_", " ")}</span></td>
              <td>{displayDate(project.startDate)}</td><td>{displayDate(project.dueDate)}</td><td>{displayDate(project.updatedAt)}</td>
              <td><Link className="back-link" to={`/tasks?projectId=${project._id}`}>View tasks</Link></td>
              {canManage && <td className="table-actions"><button className="icon-button" aria-label={`Edit ${project.name}`} type="button" onClick={() => edit(project)}><Pencil size={14} /></button><button className="icon-button danger-action" aria-label={`Archive ${project.name}`} type="button" onClick={() => void archive(project)}><Trash2 size={14} /></button></td>}
            </tr>)}
            {projects.length === 0 && <tr><td colSpan={canManage ? 8 : 7}><div className="table-state"><FolderKanban size={21} /><strong>{search || status ? "No projects match these filters." : "No projects in your scope yet."}</strong><span>Projects appear here once they are created for a department.</span></div></td></tr>}
          </tbody></table></div>}
      {!loading && !loadError && <PaginationControls pagination={pagination} onPageChange={setPage} />}
    </section>
  </AppShell>;
}
