import { useEffect, useState } from "react";
import { ArrowRight, CircleHelp, Command } from "lucide-react";
import { Link, Navigate } from "react-router-dom";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { organizationApi } from "../organizations/organizationApi.js";

export function WorkspacePage() {
  const user = useSessionStore((state) => state.user);
  const organizations = useSessionStore((state) => state.organizations);
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const [organization, setOrganization] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    if (!organizationId) {
      setLoading(false);
      setOrganization(null);
      setError("");
      return () => { active = false; };
    }

    setLoading(true);
    setError("");
    organizationApi.getCurrent(organizationId)
      .then((current) => { if (active) setOrganization(current); })
      .catch((requestError) => { if (active) setError(getApiError(requestError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [organizationId, reloadKey]);

  if (!organizationId && organizations.length) return <Navigate to="/onboarding" replace />;
  const needsSetup = organization?.onboardingState !== "complete";

  return (
    <AppShell title="Overview">
          <div className="workspace-title-row">
            <div><div className="eyebrow section-eyebrow">YOUR OPERATIONS, IN ONE PLACE</div><h1>{organization ? `Welcome, ${user?.displayName?.split(" ")[0] || "back"}.` : "Your workspace"}</h1></div>
            {organization && <span className="workspace-status"><span /> {organization.onboardingState.replace("_", " ").toUpperCase()}</span>}
          </div>
          {loading ? <div className="form-loading workspace-data-state" role="status">Loading organization workspace…</div> : error ? (
            <div className="workspace-empty"><p className="form-error" role="alert">{error}</p><button className="button button-outline" type="button" onClick={() => setReloadKey((key) => key + 1)}>Reload workspace</button></div>
          ) : organization ? (
            <div className="workspace-empty">
            <div className="empty-illustration" aria-hidden="true"><div className="empty-ring ring-a" /><div className="empty-ring ring-b" /><div className="empty-core"><Command size={23} /></div></div>
            <span className="empty-kicker">{needsSetup ? "ONE SMALL STEP TO BEGIN" : "YOUR OPERATIONS, AS THEY HAPPEN"}</span>
            <h2>{needsSetup ? "Your organization is ready for its first setup." : "Your operational workspace is ready."}</h2>
            <p>{needsSetup
              ? "Confirm your organization's regional preferences to finish onboarding. We'll never fill this space with sample activity."
              : "As your team records projects, tasks, and workflows, this view will reflect your actual operational data."}</p>
            <div className="setup-notice"><CircleHelp size={16} /><span>{organization.name} · {organization.type === "college" ? "Educational institution" : "Company"} · {organization.settings.timeZone}</span></div>
            {needsSetup
              ? <Link className="button button-primary workspace-cta" to="/onboarding">Finish setup <ArrowRight size={15} /></Link>
              : <Link className="back-link" to="/organization">Manage organization profile <ArrowRight size={15} /></Link>}
            </div>
          ) : <div className="workspace-empty"><span className="empty-kicker">NO ORGANIZATION MEMBERSHIP</span><h2>This account has no organization workspace.</h2><p>Register an organization or ask its administrator to invite you.</p><Link className="button button-primary workspace-cta" to="/register">Create an organization</Link></div>}
    </AppShell>
  );
}

