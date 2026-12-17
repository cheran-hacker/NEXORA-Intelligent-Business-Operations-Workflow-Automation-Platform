import { useCallback, useEffect, useState } from "react";
import { Activity, CirclePlus, LoaderCircle, Pencil, Play, RotateCw, Workflow } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { departmentApi } from "../operations/operationsApi.js";
import { PaginationControls } from "../operations/PaginationControls.jsx";
import { automationApi } from "./automationsApi.js";

const TRIGGERS = ["task.created", "task.completed", "task.overdue", "approval.approved", "approval.rejected", "workflow.completed"];
const ACTION_TYPES = ["create_task", "update_task_status", "assign_task", "notify", "start_workflow"];
const EMPTY_FORM = {
  name: "", description: "", departmentId: "", triggerEvent: "task.created",
  conditions: [], actions: [{ type: "notify", configText: '{"membershipId":"","title":"Automation update","message":"An operational event occurred."}' }],
  conditionEnabled: false, conditionField: "task.status", conditionOperator: "equals", conditionValue: "done",
};

function logTime(value) {
  return value ? new Date(value).toLocaleString() : "—";
}

function configHint(type) {
  if (type === "create_task") return '{"projectId":"24-character id","title":"Follow up","description":"","priority":"medium"}';
  if (type === "update_task_status") return '{"status":"in_progress"}';
  if (type === "assign_task") return '{"membershipId":"24-character id"}';
  if (type === "notify") return '{"membershipId":"24-character id","title":"Update","message":"Details"}';
  return '{"workflowId":"24-character id"}';
}

function formFromRule(rule) {
  return {
    name: rule.name,
    description: rule.description || "",
    departmentId: rule.departmentId?._id || rule.departmentId,
    triggerEvent: rule.triggerEvent,
    conditions: rule.conditions || [],
    actions: rule.actions.map((action) => ({ type: action.type, configText: JSON.stringify(action.config, null, 2) })),
    conditionEnabled: Boolean(rule.conditions?.length),
    conditionField: rule.conditions?.[0]?.field || "task.status",
    conditionOperator: rule.conditions?.[0]?.operator || "equals",
    conditionValue: JSON.stringify(rule.conditions?.[0]?.value ?? "done"),
  };
}

export function AutomationsPage() {
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const permissions = useSessionStore((state) =>
    state.organizations.find((item) => item.id === state.activeOrganizationId)?.permissions || []);
  const [rules, setRules] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [selectedRule, setSelectedRule] = useState("");
  const [logs, setLogs] = useState([]);
  const [logPagination, setLogPagination] = useState(null);
  const [logsPage, setLogsPage] = useState(1);
  const [editingId, setEditingId] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const canManage = permissions.includes("automations:manage");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [ruleResult, departmentResult] = await Promise.all([
        automationApi.list(organizationId, { page, limit: 20 }),
        departmentApi.list(organizationId, { page: 1, limit: 100 }),
      ]);
      setRules(ruleResult.items);
      setPagination(ruleResult.pagination);
      setDepartments(departmentResult.items);
      if (selectedRule && ruleResult.items.some((rule) => rule._id === selectedRule)) {
        const logResult = await automationApi.logs(organizationId, selectedRule, { page: logsPage, limit: 20 });
        setLogs(logResult.items);
        setLogPagination(logResult.pagination);
      } else {
        setLogs([]); setLogPagination(null);
      }
    } catch (requestError) { setError(getApiError(requestError)); }
    finally { setLoading(false); }
  }, [organizationId, selectedRule, page, logsPage]);

  useEffect(() => { void load(); }, [load, reloadKey]);

  function edit(rule) {
    setEditingId(rule._id);
    setForm(formFromRule(rule));
    setError(""); setSuccess("");
  }

  function resetForm() {
    setEditingId("");
    setForm(EMPTY_FORM);
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true); setError(""); setSuccess("");
    try {
      const actions = form.actions.map((action) => ({
        type: action.type,
        config: JSON.parse(action.configText),
      }));
      let conditions = [];
      if (form.conditionEnabled) {
        conditions = [{
          field: form.conditionField,
          operator: form.conditionOperator,
          value: JSON.parse(form.conditionValue),
        }];
      }
      const payload = {
        name: form.name,
        description: form.description,
        departmentId: form.departmentId,
        triggerEvent: form.triggerEvent,
        conditions,
        actions,
        enabled: false,
      };
      if (editingId) {
        await automationApi.update(organizationId, editingId, payload);
        setSuccess("Automation rule updated. Review it before enabling.");
      } else {
        const rule = await automationApi.create(organizationId, payload);
        setSelectedRule(rule._id);
        setSuccess("Automation rule created disabled. Enable it when its configuration is ready.");
      }
      resetForm();
      await load();
    } catch (requestError) {
      setError(requestError instanceof SyntaxError ? "Action configuration and condition value must be valid JSON." : getApiError(requestError));
    } finally { setSaving(false); }
  }

  async function toggle(rule) {
    setSaving(true); setError(""); setSuccess("");
    try {
      await automationApi.setEnabled(organizationId, rule._id, !rule.enabled);
      setSuccess(`Rule ${rule.enabled ? "disabled" : "enabled"}.`);
      await load();
    } catch (requestError) { setError(getApiError(requestError)); }
    finally { setSaving(false); }
  }

  async function retry(log) {
    setSaving(true); setError(""); setSuccess("");
    try {
      await automationApi.retry(organizationId, log._id);
      setSuccess("Automation retry recorded.");
      setReloadKey((key) => key + 1);
    } catch (requestError) { setError(getApiError(requestError)); }
    finally { setSaving(false); }
  }

  async function checkOverdue() {
    setSaving(true); setError(""); setSuccess("");
    try {
      const result = await automationApi.dispatchOverdue(organizationId);
      setSuccess(`Overdue scan checked ${result.scanned} tasks and dispatched ${result.dispatched} matching rule runs${result.hasMore ? "; scan again for remaining tasks" : ""}.`);
      setReloadKey((key) => key + 1);
    } catch (requestError) { setError(getApiError(requestError)); }
    finally { setSaving(false); }
  }

  async function addAction() {
    setForm((current) => ({ ...current, actions: [...current.actions, { type: "notify", configText: configHint("notify") }] }));
  }

  return <AppShell title="Automations">
    <div className="workspace-title-row"><div><div className="eyebrow section-eyebrow">EVENT-DRIVEN OPERATIONS</div><h1>Automation rules</h1></div>
      <span className="workspace-status">{pagination?.total ?? rules.length} RULES</span></div>
    <p className="module-intro">Create bounded event-driven rules. Every run and action outcome is persisted; failed actions stop safely and can be retried up to three times.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {success && <p className="form-success" role="status">{success}</p>}
    {!canManage && <div className="table-state" role="alert">Automation management permission is required.</div>}
    {canManage && <div className="automation-layout">
      <section className="operation-panel automation-editor">
        <div className="operation-form-heading"><CirclePlus size={17} /><strong>{editingId ? "Edit automation rule" : "Create automation rule"}</strong></div>
        <form className="operation-form" onSubmit={submit}>
          <label className="field-label" htmlFor="automation-name">Rule name</label>
          <input id="automation-name" required minLength={2} maxLength={160} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          <label className="field-label" htmlFor="automation-description">Description</label>
          <textarea id="automation-description" rows={2} maxLength={2000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          <label className="field-label" htmlFor="automation-department">Department</label>
          <select id="automation-department" required value={form.departmentId} onChange={(event) => setForm({ ...form, departmentId: event.target.value })}>
            <option value="">Choose department</option>{departments.map((department) => <option value={department._id} key={department._id}>{department.name}</option>)}
          </select>
          <label className="field-label" htmlFor="automation-trigger">Trigger event</label>
          <select id="automation-trigger" value={form.triggerEvent} onChange={(event) => setForm({ ...form, triggerEvent: event.target.value })}>
            {TRIGGERS.map((trigger) => <option value={trigger} key={trigger}>{trigger}</option>)}
          </select>
          <label className="automation-check"><input type="checkbox" checked={form.conditionEnabled} onChange={(event) => setForm({ ...form, conditionEnabled: event.target.checked })} /> Add a condition</label>
          {form.conditionEnabled && <div className="automation-condition-form">
            <label className="field-label" htmlFor="automation-condition-field">Supported field</label>
            <select id="automation-condition-field" value={form.conditionField} onChange={(event) => setForm({ ...form, conditionField: event.target.value })}>
              {["task.status", "task.priority", "task.title", "approval.status", "workflow.executionStatus"].map((field) => <option key={field}>{field}</option>)}
            </select>
            <label className="field-label" htmlFor="automation-condition-operator">Operator</label>
            <select id="automation-condition-operator" value={form.conditionOperator} onChange={(event) => setForm({ ...form, conditionOperator: event.target.value })}>
              {["equals", "not_equals", "greater_than", "less_than", "contains"].map((operator) => <option key={operator}>{operator}</option>)}
            </select>
            <label className="field-label" htmlFor="automation-condition-value">Comparison value (JSON scalar)</label>
            <input id="automation-condition-value" value={form.conditionValue} onChange={(event) => setForm({ ...form, conditionValue: event.target.value })} />
          </div>}
          <div className="automation-actions-heading"><strong>Actions</strong><button className="button button-outline" type="button" onClick={addAction}>Add action</button></div>
          {form.actions.map((action, index) => <div className="automation-action-form" key={index}>
            <label className="field-label" htmlFor={`automation-action-type-${index}`}>Action {index + 1}</label>
            <select id={`automation-action-type-${index}`} value={action.type} onChange={(event) => setForm({ ...form, actions: form.actions.map((item, i) => i === index ? { ...item, type: event.target.value, configText: configHint(event.target.value) } : item) })}>
              {ACTION_TYPES.map((type) => <option key={type}>{type}</option>)}
            </select>
            <label className="field-label" htmlFor={`automation-action-config-${index}`}>Action configuration (JSON)</label>
            <textarea id={`automation-action-config-${index}`} rows={4} value={action.configText} onChange={(event) => setForm({ ...form, actions: form.actions.map((item, i) => i === index ? { ...item, configText: event.target.value } : item) })} />
            <small className="field-hint">Example: {configHint(action.type)}. The server validates organization and department references.</small>
            {form.actions.length > 1 && <button className="button button-outline" type="button" onClick={() => setForm({ ...form, actions: form.actions.filter((_, i) => i !== index) })}>Remove action</button>}
          </div>)}
          <p className="field-hint">Automation-generated events are not re-triggered, preventing unbounded rule loops.</p>
          <div className="approval-actions"><button className="button button-primary" disabled={saving}>{saving ? <LoaderCircle className="spin" size={15} /> : <CirclePlus size={15} />}{editingId ? "Save rule" : "Create disabled rule"}</button>
            {editingId && <button className="button button-outline" type="button" onClick={resetForm}>Cancel edit</button>}</div>
        </form>
      </section>
      <section className="operation-panel automation-rules">
        <div className="automation-actions-heading"><h2>Rules</h2>
          <div className="approval-actions"><button className="button button-outline" type="button" disabled={saving} onClick={() => void checkOverdue()}><RotateCw size={13} />Check overdue tasks</button>
            {loading && <LoaderCircle className="spin" size={16} />}</div>
        </div>
        {rules.length === 0 && !loading ? <div className="table-state"><Workflow size={20} /><strong>No automation rules yet.</strong><span>Rules start disabled and only execute after an authorized admin enables them.</span></div>
          : <div className="automation-rule-list">{rules.map((rule) => <article className={`automation-rule-card${selectedRule === rule._id ? " selected" : ""}`} key={rule._id}>
            <div className="automation-rule-heading"><div><strong>{rule.name}</strong><small>{rule.departmentId?.name || "Department"} · {rule.triggerEvent}</small></div>
              <span className={`status-pill ${rule.enabled ? "published" : "draft"}`}>{rule.enabled ? "enabled" : "disabled"}</span></div>
            <p>{rule.description || `${rule.conditions?.length || 0} conditions · ${rule.actions?.length || 0} actions`}</p>
            <div className="approval-actions">
              <button className="button button-outline" type="button" onClick={() => { setSelectedRule(rule._id); setReloadKey((key) => key + 1); }}><Activity size={13} />Logs</button>
              <button className="button button-outline" type="button" onClick={() => edit(rule)}><Pencil size={13} />Edit</button>
              <button className="button button-outline" type="button" disabled={saving} onClick={() => void toggle(rule)}>{rule.enabled ? "Disable" : "Enable"}</button>
            </div>
          </article>)}</div>}
        {pagination && <PaginationControls pagination={pagination} onPageChange={setPage} />}
        {selectedRule && <div className="automation-log-panel"><h2>Execution logs</h2>{logs.length === 0 ? <div className="table-state">No persisted runs for this rule.</div> : logs.map((log) => <article className="automation-log-card" key={log._id}>
          <div className="automation-rule-heading"><strong>{log.triggerEvent} · {log.executionStatus}</strong><small>{logTime(log.createdAt)} · attempt {log.attempt}/3</small></div>
          {log.errorDetails && <p className="form-error">{log.errorDetails}</p>}
          <ol>{(log.actionHistory || []).map((action) => <li key={action.actionIndex}>{action.actionType}: {action.status}{action.error ? ` · ${action.error}` : ""}</li>)}</ol>
          {log.executionStatus === "failed" && log.attempt < 3 && <button className="button button-outline" disabled={saving} onClick={() => void retry(log)}><Play size={13} />Retry failed run</button>}
        </article>)}
        {logPagination && <PaginationControls pagination={logPagination} onPageChange={setLogsPage} />}
        </div>}
      </section>
    </div>}
  </AppShell>;
}
