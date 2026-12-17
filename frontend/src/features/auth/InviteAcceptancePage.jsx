import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Command, LoaderCircle } from "lucide-react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";

export function InviteAcceptancePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const status = useSessionStore((state) => state.status);
  const acceptInvitation = useSessionStore((state) => state.acceptInvitation);
  const [token, setToken] = useState(() => searchParams.get("token") || "");
  const [values, setValues] = useState({ displayName: "", password: "" });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (token) window.history.replaceState({}, "", "/invite/accept");
  }, [token]);

  if (status === "authenticated") return <Navigate to="/workspace" replace />;

  async function submit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await acceptInvitation({ invitationToken: token, ...values });
      navigate("/workspace", { replace: true });
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-glow" aria-hidden="true" />
      <section className="auth-card">
        <Link className="brand-lockup auth-brand" to="/"><span className="brand-mark"><Command size={16} /></span><span>NEXORA<span className="brand-period">.</span></span></Link>
        <Link to="/" className="auth-back"><ArrowLeft size={14} /> Back to overview</Link>
        <p className="eyebrow section-eyebrow">ORGANIZATION INVITATION</p>
        <h1>Join your organization.</h1>
        <p className="auth-intro">Create your account with the one-time invitation token shared by your organization administrator.</p>
        {!token ? <p className="form-error" role="alert">This invitation link is missing its token. Ask your organization administrator for a new invitation.</p> : (
          <form className="auth-form" onSubmit={submit}>
            <label className="field-label" htmlFor="invite-display-name">Your name</label>
            <input id="invite-display-name" autoComplete="name" required minLength={2} maxLength={120} value={values.displayName} onChange={(event) => setValues({ ...values, displayName: event.target.value })} />
            <label className="field-label" htmlFor="invite-password">Create a password</label>
            <input id="invite-password" type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={values.password} onChange={(event) => setValues({ ...values, password: event.target.value })} />
            <span className="field-hint">Use at least 12 characters. Choose a unique password.</span>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="button button-primary auth-submit" type="submit" disabled={submitting}>{submitting ? <><LoaderCircle className="spin" size={16} /> Accepting invitation…</> : <>Create account and join <ArrowRight size={15} /></>}</button>
          </form>
        )}
        <div className="auth-security">One-time invitation · Secure session · Organization-scoped access</div>
      </section>
    </main>
  );
}
