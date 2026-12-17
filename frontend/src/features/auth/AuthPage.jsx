import { useState } from "react";
import { ArrowLeft, ArrowRight, Command, LoaderCircle } from "lucide-react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";

export function AuthPage({ mode }) {
  const isRegister = mode === "register";
  const navigate = useNavigate();
  const location = useLocation();
  const status = useSessionStore((state) => state.status);
  const login = useSessionStore((state) => state.login);
  const register = useSessionStore((state) => state.register);
  const [values, setValues] = useState({
    displayName: "",
    email: "",
    password: "",
    organizationName: "",
    organizationType: "company",
  });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (status === "authenticated") return <Navigate to="/workspace" replace />;

  function update(event) {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function submit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      if (isRegister) {
        await register(values);
        navigate("/onboarding", { replace: true });
      } else {
        await login({ email: values.email, password: values.password });
        navigate(location.state?.from || "/workspace", { replace: true });
      }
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
        <Link className="brand-lockup auth-brand" to="/">
          <span className="brand-mark"><Command size={16} /></span>
          <span>NEXORA<span className="brand-period">.</span></span>
        </Link>
        <Link to="/" className="auth-back"><ArrowLeft size={14} /> Back to overview</Link>
        <p className="eyebrow section-eyebrow">{isRegister ? "START WITH YOUR ORGANIZATION" : "WELCOME BACK"}</p>
        <h1>{isRegister ? "Create your workspace." : "Sign in to NEXORA."}</h1>
        <p className="auth-intro">
          {isRegister
            ? "Set up an organization account. Your data stays private to your organization."
            : "Use your organization account to continue to your workspace."}
        </p>
        <form className="auth-form" onSubmit={submit}>
          {isRegister && (
            <>
              <label className="field-label" htmlFor="displayName">Your name</label>
              <input id="displayName" name="displayName" autoComplete="name" required minLength={2} maxLength={120} value={values.displayName} onChange={update} />
              <label className="field-label" htmlFor="organizationName">Organization name</label>
              <input id="organizationName" name="organizationName" autoComplete="organization" required minLength={2} maxLength={120} value={values.organizationName} onChange={update} />
              <label className="field-label" htmlFor="organizationType">Organization type</label>
              <select id="organizationType" name="organizationType" value={values.organizationType} onChange={update}>
                <option value="company">Company</option>
                <option value="college">College or educational institution</option>
              </select>
            </>
          )}
          <label className="field-label" htmlFor="email">Email address</label>
          <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} value={values.email} onChange={update} />
          <label className="field-label" htmlFor="password">Password</label>
          <input id="password" name="password" type="password" autoComplete={isRegister ? "new-password" : "current-password"} required minLength={isRegister ? 12 : 1} maxLength={128} value={values.password} onChange={update} />
          {isRegister && <span className="field-hint">Use at least 12 characters. Choose a unique password.</span>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button-primary auth-submit" type="submit" disabled={submitting}>
            {submitting ? <><LoaderCircle className="spin" size={16} /> Please wait…</> : <>{isRegister ? "Create organization" : "Sign in"} <ArrowRight size={15} /></>}
          </button>
        </form>
        <p className="auth-switch">
          {isRegister ? "Already have an account?" : "New to NEXORA?"}{" "}
          <Link to={isRegister ? "/login" : "/register"}>{isRegister ? "Sign in" : "Create an organization"}</Link>
        </p>
        <div className="auth-security">Secure session · Organization-scoped access · No sample data</div>
      </section>
    </main>
  );
}

