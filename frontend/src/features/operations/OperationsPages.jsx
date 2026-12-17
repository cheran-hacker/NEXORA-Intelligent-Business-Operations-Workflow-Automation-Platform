import { useCallback, useEffect, useState } from "react";
import { Bell, CheckCheck, Copy, LoaderCircle, Mail, Pencil, ShieldCheck, Trash2, UserRoundPlus } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { departmentApi, notificationApi, peopleApi, roleApi } from "./operationsApi.js";
import { PaginationControls } from "./PaginationControls.jsx";

const PERMISSION_GROUPS = {
  Organization: ["organization:read", "organization:manage"],
  Departments: ["departments:read", "departments:manage", "departments:create", "departments:delete"],
  People: ["members:read", "members:manage"],
  Roles: ["roles:manage"],
  Projects: ["projects:read", "projects:manage"],
  Tasks: ["tasks:read", "tasks:manage"],
  Notifications: ["notifications:read"],
  Workflows: ["workflows:read", "workflows:manage", "workflows:execute", "approvals:read", "approvals:decide", "automations:manage"],
  Intelligence: ["intelligence:read"],
};

function useOrganization() {
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const organization = useSessionStore((state) => state.organizations.find((item) => item.id === organizationId));
  return { organizationId, permissions: organization?.permissions || [] };
}

function PageHeading({ eyebrow, title, detail, count }) {
  return <>
    <div className="workspace-title-row"><div><div className="eyebrow section-eyebrow">{eyebrow}</div><h1>{title}</h1></div>{count !== undefined && <span className="workspace-status">{count}</span>}</div>
    {detail && <p className="module-intro">{detail}</p>}
  </>;
}

export function PeoplePage() {
  const { organizationId, permissions } = useOrganization();
  const isAdmin = permissions.includes("organization:manage");
  const canManage = permissions.includes("members:manage");
  const [members, setMembers] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [invitations, setInvitations] = useState([]);
  const [roles, setRoles] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [form, setForm] = useState({ email: "", roleId: "", departmentIds: [], mode: "invite" });
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);
  const [inviteToken, setInviteToken] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [success, setSuccess] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [editingMemberId, setEditingMemberId] = useState("");
  const [assignment, setAssignment] = useState({ roleId: "", departmentIds: [] });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const results = await Promise.all([
        peopleApi.list(organizationId, { page, limit: 20, search }),
        canManage ? peopleApi.invitations(organizationId, { page: 1, limit: 100, status: "pending" }) : Promise.resolve({ items: [] }),
        roleApi.list(organizationId),
        departmentApi.list(organizationId, { page: 1, limit: 100 }),
      ]);
      setMembers(results[0].items);
      setPagination(results[0].pagination);
      setInvitations(results[1].items);
      setRoles(results[2]);
      setDepartments(results[3].items);
    } catch (requestError) {
      setLoadError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, [organizationId, search, canManage, page]);

  useEffect(() => { void load(); }, [load, reloadKey]);
  const assignableRoles = isAdmin ? roles : roles.filter((role) => role.name === "Employee / Faculty");

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSuccess("");
    setInviteToken("");
    setInviteUrl("");
    try {
      const payload = { email: form.email.trim(), roleId: form.roleId, departmentIds: form.departmentIds };
      if (form.mode === "invite") {
        const result = await peopleApi.invite(organizationId, payload);
        setInviteToken(result.token);
        setInviteUrl(`${window.location.origin}/invite/accept?token=${encodeURIComponent(result.token)}`);
        setSuccess(`Invitation created for ${result.invitation.email}. Copy the one-time token to share it securely.`);
      } else {
        await peopleApi.add(organizationId, payload);
        setSuccess(`${payload.email} was added to the organization.`);
      }
      setForm({ ...form, email: "" });
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(member) {
    setError("");
    setSuccess("");
    try {
      const next = member.status === "active" ? "suspended" : "active";
      await peopleApi.update(organizationId, member._id, { status: next });
      setSuccess(`${member.userId?.displayName || member.userId?.email} is now ${next}.`);
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  async function removeMember(member) {
    const name = member.userId?.displayName || member.userId?.email || "this member";
    if (!window.confirm(`Remove ${name} from the organization?`)) return;
    setError("");
    setSuccess("");
    try {
      await peopleApi.remove(organizationId, member._id);
      setSuccess(`${name} was removed.`);
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  function editAssignment(member) {
    setEditingMemberId(member._id);
    setAssignment({
      roleId: member.roleId?._id || "",
      departmentIds: (member.departmentIds || []).map((department) => department._id),
    });
    setError("");
    setSuccess("");
  }

  async function saveAssignment(member) {
    setError("");
    setSuccess("");
    try {
      await peopleApi.update(organizationId, member._id, assignment);
      setSuccess(`Access updated for ${member.userId?.displayName || member.userId?.email}.`);
      setEditingMemberId("");
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  async function revoke(invitation) {
    setError("");
    setSuccess("");
    try {
      await peopleApi.revokeInvitation(organizationId, invitation._id);
      setSuccess(`Invitation to ${invitation.email} was revoked.`);
      await load();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  async function copyInvitationLink() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
    } catch {
      setError("Could not copy the invitation link. Copy it from the address shown.");
    }
  }

  return <AppShell title="People">
    <PageHeading eyebrow="TEAM AND ACCESS" title="People" detail="Manage organization membership and department assignments. Managers can only administer people in their authorized department scope." count={`${members.length} MEMBERS`} />
    <section className="operation-panel">
      {canManage && <form className="operation-form" onSubmit={submit}>
        <div className="operation-form-heading"><UserRoundPlus size={17} /><strong>Add a person</strong></div>
        <div className="operation-form-grid">
          <div><label className="field-label" htmlFor="person-email">Email address</label><input id="person-email" type="email" required maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></div>
          <div><label className="field-label" htmlFor="person-mode">Action</label><select id="person-mode" value={form.mode} onChange={(event) => setForm({ ...form, mode: event.target.value })}><option value="invite">Invite new account</option><option value="add">Add existing account</option></select></div>
          <div><label className="field-label" htmlFor="person-role">Role</label><select id="person-role" required value={form.roleId} onChange={(event) => setForm({ ...form, roleId: event.target.value })}><option value="">Choose role</option>{assignableRoles.map((role) => <option key={role._id} value={role._id}>{role.name}</option>)}</select></div>
          <div><span className="field-label">Departments</span><div className="checkbox-options">{departments.map((department) => <label key={department._id}><input type="checkbox" checked={form.departmentIds.includes(department._id)} onChange={(event) => setForm({ ...form, departmentIds: event.target.checked ? [...form.departmentIds, department._id] : form.departmentIds.filter((id) => id !== department._id) })} />{department.name}</label>)}</div></div>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {success && <p className="form-success" role="status">{success}</p>}
        {inviteToken && <div className="invite-token"><span>One-time invitation link · share securely</span><a href={inviteUrl} className="invitation-link">{inviteUrl}</a><button className="button button-outline" type="button" onClick={() => void copyInvitationLink()}><Copy size={14} />Copy link</button></div>}
        <button className="button button-primary" type="submit" disabled={saving || !form.roleId}>{saving ? <><LoaderCircle className="spin" size={15} /> Saving…</> : <><Mail size={15} />{form.mode === "invite" ? "Create invitation" : "Add member"}</>}</button>
      </form>}
      <form className="operation-search" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(searchInput.trim()); }}><label className="visually-hidden" htmlFor="people-search">Search people</label><input id="people-search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search by name or email" /><button className="button button-outline" type="submit">Search</button></form>
      {loading ? <div className="table-state" role="status"><LoaderCircle className="spin" size={18} /> Loading people…</div>
        : loadError ? <div className="table-state error-state" role="alert">{loadError}<button className="button button-outline" type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button></div>
          : <div className="table-scroll"><table className="data-table"><thead><tr><th>Person</th><th>Role</th><th>Departments</th><th>Status</th>{canManage && <th>Actions</th>}</tr></thead><tbody>
            {members.map((member) => <tr key={member._id}>
              <td><strong>{member.userId?.displayName || "Unnamed account"}</strong><small>{member.userId?.email}</small></td>
              <td>{editingMemberId === member._id ? <select aria-label={`Role for ${member.userId?.email}`} value={assignment.roleId} onChange={(event) => setAssignment({ ...assignment, roleId: event.target.value })}>{assignableRoles.map((role) => <option key={role._id} value={role._id}>{role.name}</option>)}</select> : member.roleId?.name || "Unassigned"}</td>
              <td>{editingMemberId === member._id ? <select aria-label={`Departments for ${member.userId?.email}`} multiple value={assignment.departmentIds} onChange={(event) => setAssignment({ ...assignment, departmentIds: Array.from(event.target.selectedOptions, (option) => option.value) })}>{departments.map((department) => <option key={department._id} value={department._id}>{department.name}</option>)}</select> : (member.departmentIds || []).map((department) => department.name).join(", ") || "—"}</td>
              <td><span className={`status-pill ${member.status}`}>{member.status}</span></td>
              {canManage && <td className="table-actions">
                {isAdmin && (editingMemberId === member._id
                  ? <><button className="button button-primary" type="button" onClick={() => void saveAssignment(member)}>Save</button><button className="button button-outline" type="button" onClick={() => setEditingMemberId("")}>Cancel</button></>
                  : <button className="icon-button" aria-label={`Edit access for ${member.userId?.email}`} type="button" onClick={() => editAssignment(member)}><Pencil size={14} /></button>)}
                <button className="button button-outline" type="button" onClick={() => void changeStatus(member)}>{member.status === "active" ? "Suspend" : "Reactivate"}</button>
                {(isAdmin || member.roleId?.name === "Employee / Faculty") && <button className="icon-button danger-action" type="button" aria-label={`Remove ${member.userId?.email}`} onClick={() => void removeMember(member)}><Trash2 size={14} /></button>}
              </td>}
            </tr>)}
            {members.length === 0 && <tr><td colSpan={canManage ? 5 : 4}><div className="table-state">{search ? "No members match this search." : "No people have joined this organization yet."}</div></td></tr>}
          </tbody></table></div>}
      {!loading && !loadError && <PaginationControls pagination={pagination} onPageChange={setPage} />}
      {canManage && invitations.length > 0 && <div className="pending-invitations"><h2>Pending invitations</h2>{invitations.map((invitation) => <div className="invitation-row" key={invitation._id}><span><strong>{invitation.email}</strong><small>{invitation.roleId?.name} · expires {new Date(invitation.expiresAt).toLocaleDateString()}</small></span><button className="button button-outline" type="button" onClick={() => void revoke(invitation)}>Revoke</button></div>)}</div>}
    </section>
  </AppShell>;
}

export function RolesPage() {
  const { organizationId, permissions } = useOrganization();
  const canManage = permissions.includes("roles:manage");
  const [roles, setRoles] = useState([]);
  const [name, setName] = useState("");
  const [selectedPermissions, setSelectedPermissions] = useState([]);
  const [editingId, setEditingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [success, setSuccess] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try { setRoles(await roleApi.list(organizationId)); } catch (requestError) { setLoadError(getApiError(requestError)); } finally { setLoading(false); }
  }, [organizationId]);
  useEffect(() => { void load(); }, [load, reloadKey]);

  function edit(role) { setEditingId(role._id); setName(role.name); setSelectedPermissions(role.permissions); setSuccess(""); }
  function reset() { setEditingId(""); setName(""); setSelectedPermissions([]); }
  async function submit(event) {
    event.preventDefault();
    setSaving(true); setError(""); setSuccess("");
    try {
      if (editingId) {
        await roleApi.update(organizationId, editingId, { name, permissions: selectedPermissions });
        setSuccess("Custom role updated.");
      } else {
        await roleApi.create(organizationId, { name, permissions: selectedPermissions });
        setSuccess("Custom role created.");
      }
      reset();
      await load();
    } catch (requestError) { setError(getApiError(requestError)); } finally { setSaving(false); }
  }
  async function remove(role) {
    if (!window.confirm(`Delete the custom role "${role.name}"?`)) return;
    setError(""); setSuccess("");
    try { await roleApi.remove(organizationId, role._id); setSuccess(`${role.name} deleted.`); await load(); }
    catch (requestError) { setError(getApiError(requestError)); }
  }
  return <AppShell title="Roles & permissions">
    <PageHeading eyebrow="ACCESS CONTROL" title="Roles & permissions" detail="Built-in roles are fixed. Create custom roles with an explicit set of supported organization permissions." count={`${roles.length} ROLES`} />
    <section className="operation-panel">
      {canManage && <form className="operation-form" onSubmit={submit}>
        <div className="operation-form-heading"><ShieldCheck size={17} /><strong>{editingId ? "Edit custom role" : "Create custom role"}</strong></div>
        <label className="field-label" htmlFor="role-name">Role name</label><input id="role-name" required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        <div className="permission-groups">{Object.entries(PERMISSION_GROUPS).map(([group, permissionIds]) => <fieldset key={group}><legend>{group}</legend><div className="checkbox-options">{permissionIds.map((permission) => <label key={permission}><input type="checkbox" checked={selectedPermissions.includes(permission)} onChange={(event) => setSelectedPermissions(event.target.checked ? [...selectedPermissions, permission] : selectedPermissions.filter((item) => item !== permission))} />{permission}</label>)}</div></fieldset>)}</div>
        {error && <p className="form-error" role="alert">{error}</p>}{success && <p className="form-success" role="status">{success}</p>}
        <div className="operation-form-actions"><button className="button button-primary" type="submit" disabled={saving}>{saving ? "Saving…" : editingId ? "Save role" : "Create role"}</button>{editingId && <button className="button button-outline" type="button" onClick={reset}>Cancel</button>}</div>
      </form>}
      {loading ? <div className="table-state" role="status"><LoaderCircle className="spin" size={18} /> Loading roles…</div>
        : loadError ? <div className="table-state error-state" role="alert">{loadError}<button className="button button-outline" type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button></div>
          : <div className="role-cards">{roles.map((role) => <article className="role-card" key={role._id}><div className="role-card-title"><span><strong>{role.name}</strong><small>{role.builtIn ? "Built-in role" : "Custom role"} · {role.permissions.length} permissions</small></span>{!role.builtIn && canManage && <span className="table-actions"><button className="icon-button" aria-label={`Edit ${role.name}`} type="button" onClick={() => edit(role)}><Pencil size={14} /></button><button className="icon-button danger-action" aria-label={`Delete ${role.name}`} type="button" onClick={() => void remove(role)}><Trash2 size={14} /></button></span>}</div><div className="permission-chips">{role.permissions.map((permission) => <span className="code-chip" key={permission}>{permission}</span>)}</div></article>)}{roles.length === 0 && <div className="table-state">No roles are available.</div>}</div>}
    </section>
  </AppShell>;
}

export function NotificationsPage() {
  const { organizationId, permissions } = useOrganization();
  const canRead = permissions.includes("notifications:read");
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const result = await notificationApi.list(organizationId, { page, limit: 20 });
      setItems(result.items); setPagination(result.pagination); setUnread(result.unread);
    } catch (requestError) { setError(getApiError(requestError)); } finally { setLoading(false); }
  }, [organizationId, page]);
  useEffect(() => { void load(); }, [load, reloadKey]);
  async function markRead(id) {
    setError("");
    try { await notificationApi.markRead(organizationId, id); await load(); }
    catch (requestError) { setError(getApiError(requestError)); }
  }
  async function markAllRead() {
    setError("");
    try { await notificationApi.markAllRead(organizationId); await load(); }
    catch (requestError) { setError(getApiError(requestError)); }
  }
  return <AppShell title="Notifications">
    <PageHeading eyebrow="YOUR ACTIVITY" title="Notifications" detail="Organization events relevant to your membership. Each notification is private to its recipient." count={`${unread} UNREAD`} />
    <section className="operation-panel">
      <div className="notifications-toolbar">{unread > 0 && canRead && <button className="button button-outline" type="button" onClick={() => void markAllRead()}><CheckCheck size={14} />Mark all as read</button>}</div>
      {error && <p className="form-error" role="alert">{error}<button className="button button-outline" type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button></p>}
      {loading ? <div className="table-state" role="status"><LoaderCircle className="spin" size={18} /> Loading notifications…</div>
        : items.length === 0 ? <div className="table-state"><Bell size={22} /><strong>No notifications yet.</strong><span>You'll see relevant membership and work events here.</span></div>
          : <div className="notification-list">{items.map((item) => <article className={`notification-item ${item.readAt ? "read" : "unread"}`} key={item._id}><span className="notification-icon"><Bell size={16} /></span><div className="notification-copy"><strong>{item.title}</strong><p>{item.message}</p><small>{new Date(item.createdAt).toLocaleString()}</small></div>{!item.readAt && <button className="button button-outline" type="button" onClick={() => void markRead(item._id)}>Mark read</button>}</article>)}</div>}
      {!loading && !error && <PaginationControls pagination={pagination} onPageChange={setPage} />}
    </section>
  </AppShell>;
}

