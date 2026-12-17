import { useCallback, useEffect, useState } from "react";
import { Check, CirclePlus, LoaderCircle, RotateCw, ShieldCheck, X } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { departmentApi, peopleApi, roleApi } from "../operations/operationsApi.js";
import { PaginationControls } from "../operations/PaginationControls.jsx";
import { approvalsApi } from "./approvalsApi.js";

function PageDate({ value }) {
  return value ? new Date(value).toLocaleString() : "—";
}

function ApprovalDetail({ details, canDecide, canResubmit, canCancel, onDecision, onResubmit, onCancel, busy }) {
  const [comments, setComments] = useState("");
  const request = details.request;
  return <section className="operation-panel approval-detail" aria-label="Approval request details">
    <div className="approval-detail-heading">
      <div><span className={`status-pill ${request.status}`}>{request.status.replaceAll("_", " ")}</span>
        <h2>{request.title}</h2><p>{request.description || "No additional details."}</p></div>
      <Link className="button button-outline" to="/approvals">Back to approvals</Link>
    </div>
    <div className="approval-meta">
      <span>Requested by <strong>{request.requesterMembershipId?.userId?.displayName || request.requesterMembershipId?.userId?.email || "Member"}</strong></span>
      <span>Department <strong>{request.departmentId?.name || "—"}</strong></span>
      <span>Submitted <strong><PageDate value={request.createdAt} /></strong></span>
      <span>Revision <strong>{request.revision}</strong></span>
    </div>
    <h3>Approval sequence</h3>
    <ol className="approval-level-list">{request.approverSteps.map((step, index) => <li key={`${index}-${step.status}`} className={index === request.activeStepIndex && request.status === "pending" ? "active" : ""}>
      <span>Level {index + 1}{step.status === "approved" ? " · approved" : index === request.activeStepIndex && request.status === "pending" ? " · awaiting decision" : ""}</span>
      <strong>{step.approverMembershipIds.map((member) => member.userId?.displayName || member.userId?.email || "Approver").join(", ")}</strong>
      <small>{step.decidedAt ? <PageDate value={step.decidedAt} /> : step.openedAt ? `Opened ${new Date(step.openedAt).toLocaleString()}` : "Waiting for previous level"}</small>
    </li>)}</ol>
    <h3>History</h3>
    <ol className="approval-history">{details.actions.map((action) => <li key={action._id}>
      <span className="approval-history-icon"><ShieldCheck size={14} /></span>
      <div><strong>{action.action.replaceAll("_", " ")}</strong><small>{action.actorMembershipId?.userId?.displayName || action.actorMembershipId?.userId?.email || "Member"} · <PageDate value={action.createdAt} /></small>
        {action.comments && <p>{action.comments}</p>}</div>
    </li>)}</ol>
    {(canDecide || canResubmit || request.status === "pending") && <div className="approval-action-box">
      <label className="field-label" htmlFor="approval-comments">{canDecide ? "Decision comments" : "Comment"}</label>
      <textarea id="approval-comments" rows={3} maxLength={3000} value={comments} onChange={(event) => setComments(event.target.value)} />
      {canDecide && request.status === "pending" && <div className="approval-actions">
        <button className="button button-primary" disabled={busy} onClick={() => onDecision("approve", comments)}><Check size={14} />Approve</button>
        <button className="button button-outline" disabled={busy || !comments.trim()} onClick={() => onDecision("request-changes", comments)}><RotateCw size={14} />Request changes</button>
        <button className="button button-outline" disabled={busy || !comments.trim()} onClick={() => onDecision("reject", comments)}><X size={14} />Reject</button>
      </div>}
      {canResubmit && request.status === "changes_requested" && <button className="button button-primary" disabled={busy || !comments.trim()} onClick={() => onResubmit(comments)}><RotateCw size={14} />Resubmit</button>}
      {canCancel && request.status === "pending" && <button className="button button-outline approval-cancel" disabled={busy} onClick={() => onCancel(comments)}>Cancel request</button>}
    </div>}
  </section>;
}

export function ApprovalsPage() {
  const { requestId } = useParams();
  const navigate = useNavigate();
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const organization = useSessionStore((state) => state.organizations.find((item) => item.id === organizationId));
  const permissions = organization?.permissions || [];
  const canDecide = permissions.includes("approvals:decide");
  const canCancelAsManager = permissions.includes("approvals:manage") || permissions.includes("organization:manage");
  const canSubmit = permissions.includes("approvals:read");
  const [view, setView] = useState("inbox");
  const [requests, setRequests] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [departments, setDepartments] = useState([]);
  const [members, setMembers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [details, setDetails] = useState(null);
  const [form, setForm] = useState({ title: "", description: "", departmentId: "", approverLevels: [{ type: "member", membershipId: "" }] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const results = await Promise.all([
        approvalsApi.list(organizationId, { page, limit: 20, view }),
        departmentApi.list(organizationId, { page: 1, limit: 100 }),
        peopleApi.list(organizationId, { page: 1, limit: 100 }),
        roleApi.list(organizationId),
        requestId ? approvalsApi.get(organizationId, requestId) : Promise.resolve(null),
      ]);
      setRequests(results[0].items);
      setPagination(results[0].pagination);
      setDepartments(results[1].items);
      setMembers(results[2].items);
      setRoles(results[3]);
      setDetails(results[4]);
    } catch (requestError) {
      setError(getApiError(requestError));
      setDetails(null);
    } finally {
      setLoading(false);
    }
  }, [organizationId, view, requestId, page]);

  useEffect(() => { void load(); }, [load, reloadKey]);

  async function submit(event) {
    event.preventDefault();
    setSaving(true); setError(""); setSuccess("");
    try {
      const request = await approvalsApi.create(organizationId, form);
      setSuccess("Approval request submitted and approvers have been notified.");
      navigate(`/approvals/${request._id}`);
      setForm({ title: "", description: "", departmentId: "", approverLevels: [{ type: "member", membershipId: "" }] });
      setReloadKey((key) => key + 1);
    } catch (requestError) { setError(getApiError(requestError)); }
    finally { setSaving(false); }
  }

  async function decision(action, comments) {
    setSaving(true); setError(""); setSuccess("");
    try {
      await approvalsApi.decide(organizationId, requestId, action, comments);
      setSuccess("Approval decision saved.");
      await load();
    } catch (requestError) { setError(getApiError(requestError)); }
    finally { setSaving(false); }
  }

  async function resubmit(comments) {
    setSaving(true); setError(""); setSuccess("");
    try {
      await approvalsApi.resubmit(organizationId, requestId, comments);
      setSuccess("Request resubmitted for approval.");
      await load();
    } catch (requestError) { setError(getApiError(requestError)); }
    finally { setSaving(false); }
  }

  async function cancel(comments) {
    if (!window.confirm("Cancel this approval request?")) return;
    setSaving(true); setError(""); setSuccess("");
    try {
      await approvalsApi.cancel(organizationId, requestId, comments);
      setSuccess("Approval request cancelled.");
      await load();
    } catch (requestError) { setError(getApiError(requestError)); }
    finally { setSaving(false); }
  }

  function updateLevel(index, key, value) {
    setForm((current) => ({ ...current, approverLevels: current.approverLevels.map((level, i) => i === index ? {
      ...(key === "type" ? (value === "member" ? { type: value, membershipId: "" } : { type: value, roleId: "" }) : level),
      ...(key !== "type" ? { [key]: value } : {}),
    } : level) }));
  }

  return <AppShell title="Approvals">
    <div className="workspace-title-row"><div><div className="eyebrow section-eyebrow">CONTROLLED DECISIONS</div><h1>Approvals</h1></div>
      <span className="workspace-status">{pagination?.total ?? requests.length} REQUESTS</span></div>
    <p className="module-intro">Submit operational requests, review decisions assigned to you, and follow every approval stage from submission to completion.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {success && <p className="form-success" role="status">{success}</p>}
    {requestId && loading && <div className="table-state" role="status"><LoaderCircle className="spin" size={18} /> Loading approval…</div>}
    {details && <ApprovalDetail details={details} canDecide={canDecide && (details.request.approverSteps[details.request.activeStepIndex]?.approverMembershipIds || [])
      .some((member) => String(member?._id || member) === String(organization?.membershipId))}
      canResubmit={String(details.request.requesterMembershipId?._id || details.request.requesterMembershipId) === String(organization?.membershipId)}
      canCancel={canCancelAsManager || String(details.request.requesterMembershipId?._id || details.request.requesterMembershipId) === String(organization?.membershipId)}
      onDecision={decision} onResubmit={resubmit} onCancel={cancel} busy={saving} />}
    {!requestId && <>
      {canSubmit && <section className="operation-panel approval-create-panel">
        <div className="operation-form-heading"><CirclePlus size={17} /><strong>Submit an approval request</strong></div>
        <form className="operation-form" onSubmit={submit}>
          <div className="operation-form-grid">
            <div><label className="field-label" htmlFor="approval-title">Request title</label><input id="approval-title" required minLength={2} maxLength={180} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></div>
            <div><label className="field-label" htmlFor="approval-department">Department</label><select id="approval-department" required value={form.departmentId} onChange={(event) => setForm({ ...form, departmentId: event.target.value })}><option value="">Choose department</option>{departments.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select></div>
            <div className="operation-field-wide"><label className="field-label" htmlFor="approval-description">Request details</label><textarea id="approval-description" rows={2} maxLength={3000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></div>
          </div>
          <div className="approval-levels-form">{form.approverLevels.map((level, index) => {
            const id = level.type === "member" ? level.membershipId : level.roleId;
            const eligibleRoles = roles.filter((role) => role.permissions?.includes("approvals:decide")
              || ["Organization Admin", "Manager / HOD"].includes(role.name));
            const eligibleMembers = members.filter((member) => member.status === "active"
              && (member.roleId?.permissions?.includes("approvals:decide")
                || ["Organization Admin", "Manager / HOD"].includes(member.roleId?.name)));
            return <div className="approval-level-form" key={index}><div className="approval-level-heading"><strong>Sequential approver level {index + 1}</strong>
              {index > 0 && <button type="button" className="button button-outline" onClick={() => setForm({ ...form, approverLevels: form.approverLevels.filter((_, i) => i !== index) })}>Remove</button>}</div>
              <label className="field-label" htmlFor={`approval-level-type-${index}`}>Approver type</label>
              <select id={`approval-level-type-${index}`} value={level.type} onChange={(event) => updateLevel(index, "type", event.target.value)}><option value="member">Member</option><option value="role">Role</option></select>
              <label className="field-label" htmlFor={`approval-level-target-${index}`}>{level.type === "member" ? "Approver" : "Approver role"}</label>
              <select id={`approval-level-target-${index}`} required value={id || ""} onChange={(event) => updateLevel(index, level.type === "member" ? "membershipId" : "roleId", event.target.value)}>
                <option value="">Choose {level.type}</option>
                {(level.type === "member" ? eligibleMembers : eligibleRoles).map((item) =>
                  <option key={item._id} value={item._id}>{level.type === "member" ? item.userId?.displayName || item.userId?.email : item.name}</option>)}
              </select>
            </div>;
          })}</div>
          {form.approverLevels.length < 5 && <button type="button" className="button button-outline" onClick={() => setForm({ ...form, approverLevels: [...form.approverLevels, { type: "member", membershipId: "" }] })}>Add sequential level</button>}
          <button className="button button-primary" type="submit" disabled={saving}>{saving ? <><LoaderCircle className="spin" size={15} /> Submitting…</> : "Submit request"}</button>
        </form>
      </section>}
      <section className="operation-panel approval-list-panel">
        <div className="approval-tabs" role="tablist" aria-label="Approval requests">
          <button type="button" role="tab" aria-selected={view === "inbox"} onClick={() => { setPage(1); setView("inbox"); }}>My inbox</button>
          <button type="button" role="tab" aria-selected={view === "submitted"} onClick={() => { setPage(1); setView("submitted"); }}>Submitted by me</button>
        </div>
        {loading ? <div className="table-state" role="status"><LoaderCircle className="spin" size={18} /> Loading requests…</div>
          : <div className="table-scroll"><table className="data-table"><thead><tr><th>Request</th><th>Department</th><th>Status</th><th>Submitted</th></tr></thead><tbody>
            {requests.map((request) => <tr key={request._id}><td><Link to={`/approvals/${request._id}`}><strong>{request.title}</strong></Link><small>{request.requesterMembershipId?.userId?.displayName || request.requesterMembershipId?.userId?.email}</small></td>
              <td>{request.departmentId?.name || "—"}</td><td><span className={`status-pill ${request.status}`}>{request.status.replaceAll("_", " ")}</span></td><td><PageDate value={request.createdAt} /></td></tr>)}
            {requests.length === 0 && <tr><td colSpan="4"><div className="table-state"><ShieldCheck size={20} /><strong>{view === "inbox" ? "No approval requests need your decision." : "You have not submitted any requests."}</strong><span>Requests and histories appear here only after real organizational actions.</span></div></td></tr>}
          </tbody></table></div>}
        {!loading && <PaginationControls pagination={pagination} onPageChange={setPage} />}
      </section>
    </>}
  </AppShell>;
}
