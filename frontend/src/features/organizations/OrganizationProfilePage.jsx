import { useEffect, useState } from "react";
import { Building2, Check, LoaderCircle } from "lucide-react";
import { Navigate } from "react-router-dom";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { organizationApi } from "./organizationApi.js";
import { AppShell } from "../../components/layout/AppShell.jsx";

export function OrganizationProfilePage() {
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const [values, setValues] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    if (!organizationId) return () => { active = false; };
    setLoading(true);
    setError("");
    organizationApi.getCurrent(organizationId)
      .then((organization) => {
        if (active) setValues({ ...organization, ...organization.settings });
      })
      .catch((requestError) => { if (active) setError(getApiError(requestError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [organizationId, reloadKey]);

  if (!organizationId) return <Navigate to="/login" replace />;
  const organization = useSessionStore((state) => state.organizations.find((item) => item.id === organizationId));
  const canManage = organization?.permissions?.includes("organization:manage") || false;

  function update(event) {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
    setMessage("");
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const updated = await organizationApi.updateProfile(organizationId, {
        name: values.name,
        type: values.type,
        timeZone: values.timeZone,
        locale: values.locale,
      });
      setValues({ ...updated, ...updated.settings });
      setMessage("Organization profile saved.");
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell title="Organization profile">
    <section className="profile-content">
      <div className="workspace-title-row">
        <div><div className="eyebrow section-eyebrow">ORGANIZATION SETTINGS</div><h1>Organization profile</h1></div>
        {values && <span className="workspace-status">{values.onboardingState.replace("_", " ").toUpperCase()}</span>}
      </div>
      <p className="profile-intro">Manage the organization identity and regional defaults used across this workspace.</p>
      {loading ? <div className="form-loading"><LoaderCircle className="spin" size={18} /> Loading profile…</div> : error && !values ? (
        <div className="profile-card"><p className="form-error" role="alert">{error}</p><button className="button button-outline profile-save" type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button></div>
      ) : values && (
        <form className="profile-card" onSubmit={save}>
          <div className="profile-card-heading"><span className="module-icon"><Building2 size={18} /></span><span><strong>Organization details</strong><small>Tenant-scoped profile information</small></span></div>
          <div className="onboarding-slug">Workspace address <strong>{values.slug}</strong></div>
          <label className="field-label" htmlFor="profile-name">Organization name</label>
          <input id="profile-name" name="name" disabled={!canManage} required minLength={2} maxLength={120} value={values.name} onChange={update} />
          <label className="field-label" htmlFor="profile-type">Organization type</label>
          <select id="profile-type" name="type" disabled={!canManage} value={values.type} onChange={update}>
            <option value="company">Company</option><option value="college">College or educational institution</option>
          </select>
          <div className="form-grid">
            <div><label className="field-label" htmlFor="profile-timezone">Time zone</label><input id="profile-timezone" name="timeZone" disabled={!canManage} required maxLength={64} value={values.timeZone} onChange={update} /></div>
            <div><label className="field-label" htmlFor="profile-locale">Locale</label><input id="profile-locale" name="locale" disabled={!canManage} required pattern="[a-z]{2}(-[A-Z]{2})?" maxLength={16} value={values.locale} onChange={update} /></div>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          {message && <p className="form-success" role="status"><Check size={15} />{message}</p>}
          {canManage && <button className="button button-primary profile-save" type="submit" disabled={saving}>{saving ? <><LoaderCircle className="spin" size={15} /> Saving…</> : "Save profile"}</button>}
        </form>
      )}
      {!canManage && <p className="setup-notice profile-readonly">Your role can view this profile but cannot edit organization settings.</p>}
    </section>
    </AppShell>
  );
}

