import { useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Command,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  ShieldCheck,
  UserRound,
  Users,
} from "lucide-react";
import { Link } from "react-router-dom";
import "./SignInExperience.css";

const ROLE_PERSPECTIVES = [
  {
    id: "super_admin",
    label: "Super Admin",
    icon: ShieldCheck,
    description: "Manage platform-level operations and oversee the SaaS environment.",
  },
  {
    id: "org_admin",
    label: "Organization Admin",
    icon: Building2,
    description: "Manage your organization, departments, members, roles, and permissions.",
  },
  {
    id: "manager_hod",
    label: "Manager / HOD",
    icon: Users,
    description: "Coordinate department operations, projects, tasks, and approvals.",
  },
  {
    id: "employee_faculty",
    label: "Employee / Faculty",
    icon: UserRound,
    description: "Access assigned work, update progress, and collaborate with your organization.",
  },
];

export function SignInExperience({
  values,
  error,
  submitting,
  onChange,
  onSubmit,
}) {
  const [selectedRoleId, setSelectedRoleId] = useState("org_admin");
  const [showPassword, setShowPassword] = useState(false);

  const selectedRole = ROLE_PERSPECTIVES.find((r) => r.id === selectedRoleId) || ROLE_PERSPECTIVES[1];
  const SelectedIcon = selectedRole.icon;

  return (
    <main className="signin-split-shell">
      <motion.section
        className="signin-left-panel"
        aria-label="NEXORA role perspectives"
        initial={{ opacity: 0, x: -16 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.4 }}
      >
        <div className="signin-orb signin-orb-one" aria-hidden="true" />
        <div className="signin-orb signin-orb-two" aria-hidden="true" />

        <div className="signin-left-header">
          <Link className="brand-lockup" to="/">
            <span className="brand-mark"><Command size={16} /></span>
            <span>NEXORA<span className="brand-period">.</span></span>
          </Link>
          <span className="signin-tagline">One Platform. Smarter Operations. Better Decisions.</span>
        </div>

        <div className="signin-left-hero">
          <div className="eyebrow section-eyebrow">ROLE-AWARE OPERATIONS</div>
          <h1>
            One Organization.<br />
            Four Perspectives.<br />
            <span>One Intelligent Platform.</span>
          </h1>
          <p>
            Connect people, processes, and decisions through one unified operational intelligence experience.
          </p>
        </div>

        <div className="signin-role-grid" role="group" aria-label="Choose your sign-in perspective">
          {ROLE_PERSPECTIVES.map((role) => {
            const Icon = role.icon;
            const isSelected = role.id === selectedRole.id;
            return (
              <button
                key={role.id}
                type="button"
                aria-pressed={isSelected}
                className={`signin-role-card ${isSelected ? "active" : ""}`}
                onClick={() => setSelectedRoleId(role.id)}
              >
                <div className="signin-role-head">
                  <span className="signin-role-icon"><Icon size={17} /></span>
                  {isSelected && <span className="signin-role-badge">Selected</span>}
                </div>
                <strong>{role.label}</strong>
                <small>{role.description}</small>
              </button>
            );
          })}
        </div>

        <div className="signin-left-footer">
          <LockKeyhole size={14} />
          <span>Role perspective customizes your sign-in view; permissions are strictly verified by your organization session.</span>
        </div>
      </motion.section>

      <motion.section
        className="signin-right-panel"
        aria-label="Sign in form"
        initial={{ opacity: 0, x: 16 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.4, delay: 0.05 }}
      >
        <div className="signin-form-card">
          <Link to="/" className="auth-back"><ArrowLeft size={14} /> Back to overview</Link>
          <p className="eyebrow section-eyebrow">WELCOME BACK</p>
          <h1>Sign in to NEXORA.</h1>

          <div className="signin-role-context" aria-live="polite">
            <span className="signin-role-icon"><SelectedIcon size={16} /></span>
            <div>
              <strong>Signing in as {selectedRole.label}</strong>
              <small>{selectedRole.description}</small>
            </div>
          </div>

          <form className="auth-form" onSubmit={onSubmit}>
            <label className="field-label" htmlFor="email">Email address</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              value={values.email}
              onChange={onChange}
            />

            <label className="field-label" htmlFor="password">Password</label>
            <div className="signin-password-wrap">
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                minLength={1}
                maxLength={128}
                value={values.password}
                onChange={onChange}
              />
              <button
                type="button"
                className="signin-eye-btn"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            {error && <p className="form-error" role="alert">{error}</p>}

            <button className="signin-submit-btn" type="submit" disabled={submitting}>
              {submitting
                ? <><LoaderCircle className="spin" size={16} /> Signing in…</>
                : <>Sign in <ArrowRight size={15} /></>}
            </button>
          </form>

          <p className="auth-switch">
            New to NEXORA? <Link to="/register">Create an organization</Link>
          </p>
          <div className="auth-security">Secure HttpOnly session · Server-verified permissions</div>
        </div>
      </motion.section>
    </main>
  );
}
