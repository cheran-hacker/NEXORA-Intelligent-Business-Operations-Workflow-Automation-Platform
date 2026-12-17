import { useCallback, useEffect, useState } from "react";
import { Building2, CirclePlus, LoaderCircle, Pencil, Search, Trash2 } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { departmentApi, peopleApi } from "./operationsApi.js";
import { PaginationControls } from "./PaginationControls.jsx";

const EMPTY_FORM = { name: "", code: "", description: "", parentDepartmentId: "", managerMembershipId: "" };

export function DepartmentsPage() {
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const organization = useSessionStore((state) => state.organizations.find((item) => item.id === organizationId));
  const permissions = organization?.permissions || [];
  const canCreate = permissions.includes("departments:create");
  const canManage = permissions.includes("departments:manage");
  const canDelete = permissions.includes("departments:delete");
  const isAdmin = permissions.includes("organization:manage");
  const [departments, setDepartments] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [members, setMembers] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState("");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [success, setSuccess] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [result, people] = await Promise.all([
        departmentApi.list(organizationId, { page, limit: 20, search }),
        isAdmin ? peopleApi.list(organizationId, { page: 1, limit: 100 }) : Promise.resolve({ items: [] }),
      ]);
      setDepartments(result.items);
      setPagination(result.pagination);
      setMembers(people.items);
    } catch (requestError) {
      setLoadError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [organizationId, search, isAdmin, page]);

  useEffect(() => { void load(); }, [load, reloadKey]);

  function edit(department) {
    setEditingId(department._id);
    setForm({
      name: department.name,
      code: department.code,
      description: department.description || "",
      parentDepartmentId: department.parentDepartmentId?._id || department.parentDepartmentId || "",
      managerMembershipId: department.managerMembershipId?._id || department.managerMembershipId || "",
    });
    setSuccess("");
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setEditingId("");
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");
    const values = {
      name: form.name,
      code: form.code,
      description: form.description,
      ...(isAdmin ? {
        parentDepartmentId: form.parentDepartmentId || null,
        managerMembershipId: form.managerMembershipId || null,
      } : {}),
    };
    try {
      if (editingId) {
        await departmentApi.update(organizationId, editingId, values);
        setSuccess("Department details saved.");
      } else {
        await departmentApi.create(organizationId, values);
        setSuccess("Department created.");
      }
      resetForm();
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function remove(department) {
    if (!window.confirm(`Delete ${department.name}? Departments with assigned members or child departments cannot be deleted.`)) return;
    setError("");
    setSuccess("");
    try {
      await departmentApi.remove(organizationId, department._id);
      setSuccess(`${department.name} was deleted.`);
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  const managerOptions = members.filter((member) => member.roleId?.permissions?.includes("departments:manage"));

  return (
    <AppShell title="Departments">
      <div className="workspace-title-row">
        <div><div className="eyebrow section-eyebrow">ORGANIZATION STRUCTURE</div><h1>Departments</h1></div>
        <span className="workspace-status">{departments.length} IN SCOPE</span>
      </div>
      <p className="module-intro">Keep your organization structure current. Department visibility and edits follow your assigned scope.</p>

      <section className="operation-panel">
        <form className="operation-search" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(searchText.trim()); }}>
          <label className="visually-hidden" htmlFor="department-search">Search departments</label>
          <Search size={16} /><input id="department-search" value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Search name, code, or description" />
          <button type="submit" className="button button-outline" onClick={() => setPage(1)}>Search</button>
        </form>

        {canManage && (canCreate || editingId) && (
          <form className="operation-form" onSubmit={submit}>
            <div className="operation-form-heading"><Building2 size={17} /><strong>{editingId ? "Edit department" : "Add a department"}</strong></div>
            <div className="operation-form-grid">
              <div><label className="field-label" htmlFor="department-name">Name</label><input id="department-name" required minLength={2} maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></div>
              <div><label className="field-label" htmlFor="department-code">Code</label><input id="department-code" required pattern="[A-Za-z0-9][A-Za-z0-9_-]{1,19}" maxLength={20} value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} /></div>
              <div className="operation-field-wide"><label className="field-label" htmlFor="department-description">Description</label><textarea id="department-description" maxLength={500} rows={2} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></div>
              {isAdmin && (
                <>
                  <div><label className="field-label" htmlFor="department-parent">Parent department</label><select id="department-parent" value={form.parentDepartmentId} onChange={(event) => setForm({ ...form, parentDepartmentId: event.target.value })}><option value="">None</option>{departments.filter((department) => department._id !== editingId).map((department) => <option key={department._id} value={department._id}>{department.name}</option>)}</select></div>
                  <div><label className="field-label" htmlFor="department-manager">Department manager / HOD</label><select id="department-manager" value={form.managerMembershipId} onChange={(event) => setForm({ ...form, managerMembershipId: event.target.value })}><option value="">Unassigned</option>{managerOptions.map((member) => <option key={member._id} value={member._id}>{member.userId?.displayName || member.userId?.email}</option>)}</select></div>
                </>
              )}
            </div>
            {error && <p className="form-error" role="alert">{error}</p>}
            {success && <p className="form-success" role="status">{success}</p>}
            <div className="operation-form-actions">
              <button className="button button-primary" type="submit" disabled={saving}>{saving ? <><LoaderCircle className="spin" size={15} /> Saving…</> : <>{editingId ? "Save changes" : "Create department"} <CirclePlus size={15} /></>}</button>
              {editingId && <button className="button button-outline" type="button" onClick={resetForm}>Cancel</button>}
            </div>
          </form>
        )}

        {!canCreate && canManage && !editingId && <p className="scope-note">You can edit departments in your assigned scope. Organization admins create and remove departments.</p>}

        {loading ? <div className="table-state" role="status"><LoaderCircle className="spin" size={18} /> Loading departments…</div>
          : loadError ? <div className="table-state error-state" role="alert">{loadError}<button className="button button-outline" type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button></div>
            : departments.length === 0 ? <div className="table-state"><Building2 size={22} /><strong>{search ? "No departments match this search." : "No departments are in your scope yet."}</strong><span>Departments created for this organization will appear here.</span></div>
              : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead><tr><th>Department</th><th>Code</th><th>Parent</th><th>Manager / HOD</th><th>Updated</th>{(canManage || canDelete) && <th>Actions</th>}</tr></thead>
                    <tbody>{departments.map((department) => (
                      <tr key={department._id}>
                        <td><strong>{department.name}</strong><small>{department.description || "No description"}</small></td>
                        <td><span className="code-chip">{department.code}</span></td>
                        <td>{department.parentDepartmentId?.name || "—"}</td>
                        <td>{department.managerMembershipId?.userId?.displayName || "Unassigned"}</td>
                        <td>{new Date(department.updatedAt).toLocaleDateString()}</td>
                        {(canManage || canDelete) && <td className="table-actions">{canManage && <button className="icon-button" aria-label={`Edit ${department.name}`} type="button" onClick={() => edit(department)}><Pencil size={14} /></button>}{canDelete && <button className="icon-button danger-action" aria-label={`Delete ${department.name}`} type="button" onClick={() => void remove(department)}><Trash2 size={14} /></button>}</td>}
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
        {!loading && !loadError && <PaginationControls pagination={pagination} onPageChange={setPage} />}
      </section>
    </AppShell>
  );
}

