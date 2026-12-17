import { useEffect, useState } from "react";
import { ArrowRight, Building2, CheckCircle2, Command, LoaderCircle } from "lucide-react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { organizationApi } from "./organizationApi.js";

export function OnboardingPage() {
  const navigate = useNavigate();
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const user = useSessionStore((state) => state.user);
  const [profile, setProfile] = useState(null);
  const [values, setValues] = useState({ name: "", type: "company", timeZone: "UTC", locale: "en" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    if (!organizationId) return () => { active = false; };
    setLoading(true);
    setError("");
    organizationApi.getCurrent(organizationId)
      .then((organization) => {
        if (!active) return;
        setProfile(organization);
        setValues({
          name: organization.name,
          type: organization.type,
          timeZone: organization.settings.timeZone,
          locale: organization.settings.locale,
        });
        if (organization.onboardingState === "complete") navigate("/workspace", { replace: true });
      })
      .catch((requestError) => { if (active) setError(getApiError(requestError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [organizationId, navigate, reloadKey]);

  if (!organizationId) return <Navigate to="/login" replace />;

  function update(event) {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function complete(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await organizationApi.updateProfile(organizationId, values);
      await organizationApi.completeOnboarding(organizationId);
      navigate("/workspace", { replace: true });
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="onboarding-page">
      <header className="onboarding-header">
        <Link className="brand-lockup" to="/"><span className="brand-mark"><Command size={16} /></span><span>NEXORA<span className="brand-period">.</span></span></Link>
        <span className="onboarding-user">{user?.displayName}</span>
      </header>
      <section className="onboarding-content">
        <div className="onboarding-stepper"><span className="step-active">01 <small>ORGANIZATION</small></span><i /><span>02 <small>WORKSPACE</small></span></div>
        <div className="onboarding-icon"><Building2 size={21} /></div>
        <p className="eyebrow section-eyebrow">YOUR ORGANIZATION, YOUR WAY</p>
        <h1>Set up your organization.</h1>
        <p className="onboarding-copy">Confirm the basics so NEXORA can use the right language and local settings. You can update these details later.</p>
        {loading ? <div className="form-loading" role="status"><LoaderCircle className="spin" size={18} /> Loading organization profile…</div> : error ? (
          <div className="onboarding-form"><p className="form-error" role="alert">{error}</p><button className="button button-outline profile-save" type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button></div>
        ) : (
          <form className="onboarding-form" onSubmit={complete}>
            {profile && <div className="onboarding-slug">Workspace address <strong>{profile.slug}</strong></div>}
            <label className="field-label" htmlFor="setup-name">Organization name</label>
            <input id="setup-name" name="name" required minLength={2} maxLength={120} value={values.name} onChange={update} />
            <label className="field-label" htmlFor="setup-type">Organization type</label>
            <select id="setup-type" name="type" value={values.type} onChange={update}>
              <option value="company">Company</option>
              <option value="college">College or educational institution</option>
            </select>
            <div className="form-grid">
              <div><label className="field-label" htmlFor="setup-timezone">Time zone</label><input id="setup-timezone" name="timeZone" required maxLength={64} value={values.timeZone} onChange={update} /></div>
              <div><label className="field-label" htmlFor="setup-locale">Locale</label><input id="setup-locale" name="locale" required pattern="[a-z]{2}(-[A-Z]{2})?" maxLength={16} value={values.locale} onChange={update} /></div>
            </div>
            <div className="setup-confirmation"><CheckCircle2 size={16} /><span>Your organization workspace is private. No sample employees or operational data will be added.</span></div>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button type="submit" className="button button-primary auth-submit" disabled={saving}>
              {saving ? <><LoaderCircle className="spin" size={16} /> Saving setup…</> : <>Complete setup <ArrowRight size={15} /></>}
            </button>
          </form>
        )}
      </section>
      <footer className="onboarding-footer">NEXORA · Intelligent business operations &amp; workflow automation</footer>
    </main>
  );
}

