import { useCallback, useEffect, useState } from "react";
import { Activity, CirclePlus, GitBranch, LoaderCircle, Play, Search, Trash2 } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { departmentApi } from "../operations/operationsApi.js";
import { PaginationControls } from "../operations/PaginationControls.jsx";
import { createIdempotencyKey, workflowApi } from "./workflowsApi.js";

const EMPTY_FORM = { name: "", description: "", departmentId: "" };
const STATUSES = ["draft", "published", "archived"];

function displayDate(value) {
  return value ? new Date(value).toLocaleString() : "—";
}

function statusLabel(status) {
  return status ? status.replaceAll("_", " ") : "draft";
}

export function WorkflowsPage() {
  const navigate = useNavigate();
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const organization = useSessionStore((state) => state.organizations.find((item) => item.id === organizationId));
  const permissions = organization?.permissions || [];
  const canManage = permissions.includes("workflows:manage");
  const canExecute = permissions.includes("workflows:execute");
  const [workflows, setWorkflows] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [status, setStatus] = useState("");
  const [contextText, setContextText] = useState("{}");
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [success, setSuccess] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [activeActionId, setActiveActionId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [result, departmentResult] = await Promise.all([
        workflowApi.list(organizationId, { page, limit: 20, search, ...(status ? { status } : {}) }),
        canManage ? departmentApi.list(organizationId, { page: 1, limit: 100 }) : Promise.resolve({ items: [] }),
      ]);
      setWorkflows(result.items);
      setPagination(result.pagination);
      setDepartments(departmentResult.items);
    } catch (requestError) {
      setLoadError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [organizationId, page, search, status, canManage]);

  useEffect(() => { void load(); }, [load, reloadKey]);

  async function createWorkflow(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const result = await workflowApi.create(organizationId, form);
      setSuccess(`“${result.workflow.name}” was created as a draft.`);
      navigate(`/workflows/${result.workflow._id}/edit`);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function executeWorkflow(workflow) {
    const versionId = workflow.currentPublishedVersionId?._id || workflow.currentPublishedVersionId;
    if (!versionId) {
      setError("Publish a workflow version before executing it.");
      return;
    }
    if (!window.confirm(`Execute “${workflow.name}” using published version ${workflow.currentPublishedVersion}?`)) return;
    let context;
    try {
      context = JSON.parse(contextText);
      if (!context || Array.isArray(context) || typeof context !== "object") throw new TypeError();
    } catch {
      setError("Execution input must be a JSON object.");
      return;
    }
    setActiveActionId(workflow._id);
    setError("");
    setSuccess("");
    try {
      const execution = await workflowApi.execute(
        organizationId,
        workflow._id,
        { versionId, context },
        createIdempotencyKey(),
      );
      setSuccess(`Execution ${execution.executionStatus}: ${workflow.name} · v${workflow.currentPublishedVersion}.`);
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setActiveActionId("");
    }
  }

  async function archiveWorkflow(workflow) {
    if (!window.confirm(`Archive “${workflow.name}”? Existing published versions and execution history will be retained.`)) return;
    setActiveActionId(workflow._id);
    setError("");
    setSuccess("");
    try {
      await workflowApi.archive(organizationId, workflow._id);
      setSuccess(`“${workflow.name}” was archived.`);
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setActiveActionId("");
    }
  }

  return <AppShell title="Workflows">
    <div className="workspace-title-row">
      <div><div className="eyebrow section-eyebrow">WORKFLOW AUTOMATION</div><h1>Workflows</h1></div>
      <span className="workspace-status">{pagination?.total ?? workflows.length} WORKFLOWS</span>
    </div>
    <p className="module-intro">Design controlled, versioned processes for work in your authorized departments. Execution records are based on persisted workflow runs.</p>
    <section className="operation-panel workflow-list-panel">
      {canManage && <form className="operation-form workflow-create-form" onSubmit={createWorkflow}>
        <div className="operation-form-heading"><GitBranch size={17} /><strong>Create a workflow</strong></div>
        <div className="operation-form-grid">
          <div><label className="field-label" htmlFor="workflow-name">Workflow name</label><input id="workflow-name" required minLength={2} maxLength={160} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></div>
          <div><label className="field-label" htmlFor="workflow-department">Department</label><select id="workflow-department" required value={form.departmentId} onChange={(event) => setForm({ ...form, departmentId: event.target.value })}><option value="">Choose department</option>{departments.map((department) => <option value={department._id} key={department._id}>{department.name}</option>)}</select></div>
          <div className="operation-field-wide"><label className="field-label" htmlFor="workflow-description">Workflow description</label><textarea id="workflow-description" maxLength={2000} rows={2} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></div>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {success && <p className="form-success" role="status">{success}</p>}
        <button className="button button-primary" type="submit" disabled={saving || !departments.length}>
          {saving ? <><LoaderCircle className="spin" size={15} /> Creating…</> : <><CirclePlus size={15} />Create workflow</>}
        </button>
      </form>}
      {!canManage && error && <p className="form-error" role="alert">{error}</p>}
      {canExecute && <div className="workflow-run-context">
        <div><strong>Execution input</strong><small>JSON values are available to condition nodes through input.* paths.</small></div>
        <label className="visually-hidden" htmlFor="workflow-run-context">Workflow execution input JSON</label>
        <textarea id="workflow-run-context" rows={2} value={contextText} onChange={(event) => setContextText(event.target.value)} />
      </div>}
      <form className="operation-search workflow-search" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(searchInput.trim()); }}>
        <label className="visually-hidden" htmlFor="workflow-search">Search workflows</label><Search size={16} />
        <input id="workflow-search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search workflows" />
        <select aria-label="Filter workflow status" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}>
          <option value="">All statuses</option>{STATUSES.map((item) => <option key={item} value={item}>{statusLabel(item)}</option>)}
        </select>
        <button className="button button-outline" type="submit">Search</button>
      </form>
      {loadError && <div className="table-state error-state" role="alert">{loadError}<button className="button button-outline" type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button></div>}
      {loading ? <div className="table-state" role="status"><LoaderCircle className="spin" size={18} /> Loading workflows…</div>
        : loadError ? null
          : <div className="table-scroll"><table className="data-table workflow-table">
            <thead><tr><th>Workflow</th><th>Department</th><th>Status</th><th>Version</th><th>Updated</th><th>Actions</th></tr></thead>
            <tbody>
              {workflows.map((workflow) => <tr key={workflow._id}>
                <td><strong>{workflow.name}</strong><small>{workflow.description || "No description"}</small>
                  <small>Created by {workflow.createdByMembershipId?.userId?.displayName || workflow.createdByMembershipId?.userId?.email || "Unknown"}</small>
                </td>
                <td>{workflow.departmentId?.name || "—"}</td>
                <td><span className={`status-pill ${workflow.status}`}>{statusLabel(workflow.status)}</span></td>
                <td>{workflow.currentPublishedVersion ? `v${workflow.currentPublishedVersion} published` : workflow.versionCounter ? `Draft v${workflow.versionCounter}` : "No published version"}</td>
                <td>{displayDate(workflow.updatedAt)}</td>
                <td className="workflow-actions">
                  {canManage && workflow.status !== "archived" && <Link className="button button-outline" to={`/workflows/${workflow._id}/edit`}>Edit</Link>}
                  <Link className="button button-outline" to={`/workflows/${workflow._id}/executions`}><Activity size={13} />Runs</Link>
                  {canExecute && workflow.currentPublishedVersion && workflow.status !== "archived"
                    && <button className="button button-outline" type="button" disabled={activeActionId === workflow._id} onClick={() => void executeWorkflow(workflow)}>
                      {activeActionId === workflow._id ? <LoaderCircle className="spin" size={13} /> : <Play size={13} />}Run
                    </button>}
                  {canManage && workflow.status !== "archived"
                    && <button className="icon-button danger-action" type="button" aria-label={`Archive ${workflow.name}`} disabled={activeActionId === workflow._id} onClick={() => void archiveWorkflow(workflow)}><Trash2 size={14} /></button>}
                </td>
              </tr>)}
              {workflows.length === 0 && <tr><td colSpan="6"><div className="table-state"><GitBranch size={21} /><strong>{search || status ? "No workflows match these filters." : "No workflows in your scope yet."}</strong><span>Draft workflows created for your authorized departments will appear here.</span></div></td></tr>}
            </tbody>
          </table></div>}
      {!loading && !loadError && <PaginationControls pagination={pagination} onPageChange={setPage} />}
    </section>
  </AppShell>;
}
