import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  Command,
  Eye,
  EyeOff,
  FolderKanban,
  GitBranch,
  GraduationCap,
  Layers,
  LoaderCircle,
  Lock,
  Mail,
  ShieldCheck,
  User,
  Users,
  Zap,
} from "lucide-react";
import { Link } from "react-router-dom";
import "./RegisterExperience.css";

const STEPS = [
  { number: 1, title: "Account Details" },
  { number: 2, title: "Organization Details" },
  { number: 3, title: "Review & Create" },
];

const ORGANIZATION_TYPES = [
  {
    value: "company",
    title: "Company",
    icon: Building2,
    description: "For business organizations, teams, departments, projects, and operational workflows.",
  },
  {
    value: "college",
    title: "College",
    icon: GraduationCap,
    description: "For academic departments, faculty operations, administrative projects, and institutional workflows.",
  },
];

const BENEFITS = [
  {
    icon: Layers,
    title: "Unified Operations",
    description: "Connect people, projects, and processes.",
  },
  {
    icon: Zap,
    title: "Intelligent Workflows",
    description: "Automate, monitor, and improve how work happens.",
  },
  {
    icon: BarChart3,
    title: "Evidence-Based Decisions",
    description: "Turn operational data into meaningful insights.",
  },
];

function validateStep(step, values) {
  const errors = {};
  if (step === 1) {
    if (!values.displayName || values.displayName.trim().length < 2) {
      errors.displayName = "Enter your full name (at least 2 characters).";
    }
    const email = (values.email || "").trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = "Enter a valid work or institutional email address.";
    }
    if (!values.password || values.password.length < 12) {
      errors.password = "Password must be at least 12 characters long.";
    }
  }
  if (step === 2) {
    if (!values.organizationName || values.organizationName.trim().length < 2) {
      errors.organizationName = "Enter your organization name (at least 2 characters).";
    }
    if (!["company", "college"].includes(values.organizationType)) {
      errors.organizationType = "Select an organization type.";
    }
  }
  return errors;
}

export function RegisterExperience({
  values,
  error,
  submitting,
  onChange,
  onFieldChange,
  onSubmit,
}) {
  const reduceMotion = useReducedMotion();
  const [step, setStep] = useState(1);
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});

  function handleFieldInput(event) {
    const { name } = event.target;
    if (fieldErrors[name]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
    onChange(event);
  }

  function selectOrganizationType(typeValue) {
    if (fieldErrors.organizationType) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.organizationType;
        return next;
      });
    }
    onFieldChange("organizationType", typeValue);
  }

  function handleNext() {
    const errors = validateStep(step, values);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setStep((current) => Math.min(3, current + 1));
  }

  function handleBack() {
    setFieldErrors({});
    setStep((current) => Math.max(1, current - 1));
  }

  function handleFormSubmit(event) {
    event.preventDefault();
    if (step < 3) {
      handleNext();
      return;
    }
    const step1Errors = validateStep(1, values);
    const step2Errors = validateStep(2, values);
    const allErrors = { ...step1Errors, ...step2Errors };
    if (Object.keys(allErrors).length > 0) {
      setFieldErrors(allErrors);
      setStep(Object.keys(step1Errors).length > 0 ? 1 : 2);
      return;
    }
    onSubmit(event);
  }

  const selectedOrgType =
    ORGANIZATION_TYPES.find((item) => item.value === values.organizationType) ||
    ORGANIZATION_TYPES[0];

  const floatTransition = reduceMotion
    ? { duration: 0 }
    : { duration: 4.5, repeat: Infinity, repeatType: "mirror", ease: "easeInOut" };

  return (
    <main className="reg-split-shell">
      <section className="reg-brand-panel" aria-label="NEXORA platform overview">
        <div className="reg-brand-mesh" aria-hidden="true" />

        <div className="reg-brand-top">
          <Link className="reg-logo-lockup" to="/" aria-label="NEXORA home">
            <span className="reg-logo-mark"><Command size={17} /></span>
            <span>NEXORA<span className="reg-logo-dot">.</span></span>
          </Link>
          <p className="reg-eyebrow">
            INTELLIGENT BUSINESS OPERATIONS &amp; WORKFLOW AUTOMATION PLATFORM
          </p>
          <h1>
            Build a Smarter Organization.{" "}
            <span>Start With One Workspace.</span>
          </h1>
          <p className="reg-brand-desc">
            Bring your people, departments, projects, workflows, and decisions
            together in one connected operational intelligence platform.
          </p>
        </div>

        <div className="reg-hub-stage" aria-hidden="true">
          <svg className="reg-hub-svg" viewBox="0 0 520 300" fill="none">
            <ellipse
              cx="260"
              cy="150"
              rx="190"
              ry="96"
              stroke="rgba(255,255,255,0.2)"
              strokeDasharray="5 6"
            />
            <ellipse
              cx="260"
              cy="150"
              rx="130"
              ry="64"
              stroke="rgba(233,213,255,0.26)"
            />
            <path d="M126 76 L260 150 L394 76" stroke="rgba(255,255,255,0.28)" strokeWidth="1.3" />
            <path d="M114 196 L260 150 L404 196" stroke="rgba(255,255,255,0.28)" strokeWidth="1.3" />
            <path d="M260 150 L260 250" stroke="rgba(255,255,255,0.28)" strokeWidth="1.3" />
          </svg>

          <div className="reg-hub-core">
            <Command size={22} />
            <strong>NEXORA</strong>
            <span>Workspace</span>
          </div>

          <motion.div
            className="reg-node reg-node-people"
            animate={reduceMotion ? undefined : { y: [0, -5, 0] }}
            transition={floatTransition}
          >
            <Users size={14} />
            <div>
              <strong>People</strong>
              <span>Roles &amp; Teams</span>
            </div>
          </motion.div>

          <motion.div
            className="reg-node reg-node-workflows"
            animate={reduceMotion ? undefined : { y: [0, 5, 0] }}
            transition={floatTransition}
          >
            <GitBranch size={14} />
            <div>
              <strong>Workflows</strong>
              <span>Automated Rules</span>
            </div>
          </motion.div>

          <motion.div
            className="reg-node reg-node-projects"
            animate={reduceMotion ? undefined : { y: [0, 4, 0] }}
            transition={floatTransition}
          >
            <FolderKanban size={14} />
            <div>
              <strong>Projects</strong>
              <span>Tasks &amp; Milestones</span>
            </div>
          </motion.div>

          <motion.div
            className="reg-node reg-node-approvals"
            animate={reduceMotion ? undefined : { y: [0, -4, 0] }}
            transition={floatTransition}
          >
            <CheckCircle2 size={14} />
            <div>
              <strong>Approvals</strong>
              <span>Audit-Ready</span>
            </div>
          </motion.div>

          <div className="reg-node reg-node-departments">
            <Building2 size={14} />
            <span>Departments</span>
          </div>
        </div>

        <div className="reg-benefits">
          {BENEFITS.map(({ icon: Icon, title, description }) => (
            <div className="reg-benefit-item" key={title}>
              <span className="reg-benefit-icon"><Icon size={16} /></span>
              <div>
                <strong>{title}</strong>
                <span>{description}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="reg-form-panel">
        <motion.div
          className="reg-card"
          initial={reduceMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
        >
          <div className="reg-card-topbar">
            <Link className="reg-card-brand" to="/">
              <span className="reg-card-brand-mark"><Command size={15} /></span>
              <span>NEXORA<span className="reg-logo-dot">.</span></span>
            </Link>
            <Link to="/" className="reg-back-link">
              <ArrowLeft size={14} /> Back to overview
            </Link>
          </div>

          <div className="reg-card-header">
            <h1>Create Your Workspace.</h1>
            <p>Set up your organization and bring your operations together.</p>
          </div>

          <nav className="reg-stepper" aria-label="Registration steps">
            {STEPS.map((item, idx) => {
              const isActive = step === item.number;
              const isDone = step > item.number;
              return (
                <div className="reg-step-wrap" key={item.number}>
                  <button
                    type="button"
                    className={`reg-step-pill ${isActive ? "is-active" : ""} ${isDone ? "is-done" : ""}`}
                    onClick={() => {
                      if (item.number < step) {
                        setFieldErrors({});
                        setStep(item.number);
                      }
                    }}
                    disabled={item.number > step}
                    aria-current={isActive ? "step" : undefined}
                  >
                    <span className="reg-step-num">
                      {isDone ? <Check size={12} /> : item.number}
                    </span>
                    <span className="reg-step-label">{item.title}</span>
                  </button>
                  {idx < STEPS.length - 1 && <span className="reg-step-line" aria-hidden="true" />}
                </div>
              );
            })}
          </nav>

          <form className="reg-form" onSubmit={handleFormSubmit} noValidate>
            {step === 1 && (
              <div className="reg-step-body">
                <div className="reg-field-group">
                  <label className="reg-label" htmlFor="displayName">Your name</label>
                  <div className={`reg-input-wrap ${fieldErrors.displayName ? "has-error" : ""}`}>
                    <User size={16} className="reg-input-icon" aria-hidden="true" />
                    <input
                      id="displayName"
                      name="displayName"
                      autoComplete="name"
                      placeholder="Enter your full name"
                      required
                      minLength={2}
                      maxLength={120}
                      value={values.displayName}
                      onChange={handleFieldInput}
                      aria-invalid={Boolean(fieldErrors.displayName)}
                    />
                  </div>
                  {fieldErrors.displayName && (
                    <p className="reg-field-error" role="alert">{fieldErrors.displayName}</p>
                  )}
                </div>

                <div className="reg-field-group">
                  <label className="reg-label" htmlFor="email">Email address</label>
                  <div className={`reg-input-wrap ${fieldErrors.email ? "has-error" : ""}`}>
                    <Mail size={16} className="reg-input-icon" aria-hidden="true" />
                    <input
                      id="email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@organization.com"
                      required
                      maxLength={254}
                      value={values.email}
                      onChange={handleFieldInput}
                      aria-invalid={Boolean(fieldErrors.email)}
                    />
                  </div>
                  {fieldErrors.email && (
                    <p className="reg-field-error" role="alert">{fieldErrors.email}</p>
                  )}
                </div>

                <div className="reg-field-group">
                  <label className="reg-label" htmlFor="password">Password</label>
                  <div className={`reg-input-wrap ${fieldErrors.password ? "has-error" : ""}`}>
                    <Lock size={16} className="reg-input-icon" aria-hidden="true" />
                    <input
                      id="password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="Create a strong password"
                      required
                      minLength={12}
                      maxLength={128}
                      value={values.password}
                      onChange={handleFieldInput}
                      aria-invalid={Boolean(fieldErrors.password)}
                    />
                    <button
                      type="button"
                      className="reg-pw-toggle"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  <p className="reg-field-hint">
                    Use at least 12 characters. Choose a unique password.
                  </p>
                  {fieldErrors.password && (
                    <p className="reg-field-error" role="alert">{fieldErrors.password}</p>
                  )}
                </div>

                <div className="reg-actions single">
                  <button
                    type="button"
                    className="reg-btn-primary"
                    onClick={handleNext}
                  >
                    Next: Organization Details <ArrowRight size={16} />
                  </button>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="reg-step-body">
                <div className="reg-field-group">
                  <span className="reg-label" id="org-type-label">Organization type</span>
                  <div
                    className="reg-org-type-grid"
                    role="radiogroup"
                    aria-labelledby="org-type-label"
                  >
                    {ORGANIZATION_TYPES.map((typeItem) => {
                      const Icon = typeItem.icon;
                      const selected = values.organizationType === typeItem.value;
                      return (
                        <button
                          key={typeItem.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`reg-org-type-card ${selected ? "is-selected" : ""}`}
                          onClick={() => selectOrganizationType(typeItem.value)}
                        >
                          <div className="reg-org-type-head">
                            <span className="reg-org-type-icon"><Icon size={18} /></span>
                            <strong>{typeItem.title}</strong>
                            <span className="reg-org-check">
                              {selected && <Check size={13} />}
                            </span>
                          </div>
                          <p>{typeItem.description}</p>
                        </button>
                      );
                    })}
                  </div>
                  {fieldErrors.organizationType && (
                    <p className="reg-field-error" role="alert">{fieldErrors.organizationType}</p>
                  )}
                </div>

                <div className="reg-field-group">
                  <label className="reg-label" htmlFor="organizationName">Organization name</label>
                  <div className={`reg-input-wrap ${fieldErrors.organizationName ? "has-error" : ""}`}>
                    <Building2 size={16} className="reg-input-icon" aria-hidden="true" />
                    <input
                      id="organizationName"
                      name="organizationName"
                      autoComplete="organization"
                      placeholder={
                        values.organizationType === "college"
                          ? "e.g. St. Xavier Institute of Technology"
                          : "e.g. Acme Operations Corp"
                      }
                      required
                      minLength={2}
                      maxLength={120}
                      value={values.organizationName}
                      onChange={handleFieldInput}
                      aria-invalid={Boolean(fieldErrors.organizationName)}
                    />
                  </div>
                  {fieldErrors.organizationName && (
                    <p className="reg-field-error" role="alert">{fieldErrors.organizationName}</p>
                  )}
                </div>

                <div className="reg-actions">
                  <button
                    type="button"
                    className="reg-btn-secondary"
                    onClick={handleBack}
                  >
                    <ArrowLeft size={15} /> Previous
                  </button>
                  <button
                    type="button"
                    className="reg-btn-primary"
                    onClick={handleNext}
                  >
                    Next: Review &amp; Create <ArrowRight size={16} />
                  </button>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="reg-step-body">
                <div className="reg-review-card">
                  <div className="reg-review-head">
                    <ShieldCheck size={17} />
                    <strong>Workspace Setup Summary</strong>
                  </div>
                  <dl className="reg-review-list">
                    <div>
                      <dt>Account Owner</dt>
                      <dd>{values.displayName}</dd>
                    </div>
                    <div>
                      <dt>Email Address</dt>
                      <dd>{values.email}</dd>
                    </div>
                    <div>
                      <dt>Organization Name</dt>
                      <dd>{values.organizationName}</dd>
                    </div>
                    <div>
                      <dt>Organization Type</dt>
                      <dd>{selectedOrgType.title}</dd>
                    </div>
                    <div>
                      <dt>Password</dt>
                      <dd>Configured ({values.password.length} characters)</dd>
                    </div>
                  </dl>
                </div>

                {error && <p className="reg-api-error" role="alert">{error}</p>}

                <div className="reg-actions">
                  <button
                    type="button"
                    className="reg-btn-secondary"
                    onClick={handleBack}
                    disabled={submitting}
                  >
                    <ArrowLeft size={15} /> Previous
                  </button>
                  <button
                    type="submit"
                    className="reg-btn-primary"
                    disabled={submitting}
                  >
                    {submitting ? (
                      <><LoaderCircle className="spin" size={16} /> Creating workspace…</>
                    ) : (
                      <>Create organization <ArrowRight size={16} /></>
                    )}
                  </button>
                </div>
              </div>
            )}
          </form>

          <p className="reg-switch">
            Already have an account? <Link to="/login">Sign In</Link>
          </p>
          <div className="reg-security">
            Secure session · Organization-scoped access · No sample data
          </div>
        </motion.div>
      </section>
    </main>
  );
}
