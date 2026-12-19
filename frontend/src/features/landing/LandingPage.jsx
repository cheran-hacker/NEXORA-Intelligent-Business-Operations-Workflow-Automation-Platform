import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Building2,
  Check,
  CircleHelp,
  Command,
  Compass,
  FolderKanban,
  GitBranch,
  GraduationCap,
  Layers3,
  Menu,
  MessageSquareText,
  Moon,
  Network,
  Orbit,
  Radar,
  SlidersHorizontal,
  Sparkles,
  Sun,
  TrendingUp,
  Workflow,
  X,
} from "lucide-react";
import "./LandingPage.css";

const THEMES = ["dark", "light", "purple"];

const SHOWCASE_TABS = [
  {
    id: "workspace",
    label: "Workspace",
    icon: LayoutIcon,
    eyebrow: "UNIFIED TENANT WORKSPACE",
    title: "One organization view grounded in real work",
    description: "Every company or college workspace starts empty and fills strictly with your persisted departments, projects, tasks, approvals, and workflows.",
    bullets: [
      "Department-scoped visibility for Admins, HODs, and Faculty",
      "Real-time operational counts with zero sample metrics",
      "Light, dark, and purple themes persisted per account",
    ],
    windowTitle: "NEXORA · Workspace Overview",
    kpis: [
      { label: "Organization", value: "Isolated" },
      { label: "Role Scope", value: "Verified" },
      { label: "Sample Data", value: "None" },
    ],
    flow: ["Organization", "Departments", "Projects & Tasks", "Approvals"],
    route: "/workspace",
  },
  {
    id: "workflows",
    label: "Workflow Builder",
    icon: Workflow,
    eyebrow: "VISUAL AUTOMATION",
    title: "Immutable workflow versions with safe retries",
    description: "Build acyclic graphs with Start, Task, Condition, Approval, and End nodes. Publish immutable snapshots and track every execution step.",
    bullets: [
      "Server-side DAG and condition validation before publish",
      "Sequential approval pauses and resumable execution",
      "Idempotent node retries without duplicate tasks",
    ],
    windowTitle: "NEXORA · Workflow Editor",
    kpis: [
      { label: "Graph Check", value: "Acyclic" },
      { label: "Versioning", value: "Immutable" },
      { label: "Node Cap", value: "100" },
    ],
    flow: ["Start", "Task Node", "Condition", "Approval", "End"],
    route: "/workflows",
  },
  {
    id: "mining",
    label: "Process Mining",
    icon: GitBranch,
    eyebrow: "EXECUTION DISCOVERY",
    title: "Reconstruct how processes actually operate",
    description: "Analyze persisted WorkflowExecution, TaskHistory, and ApprovalAction records to uncover variants, bottlenecks, and exact-version conformance.",
    bullets: [
      "Separates actual persisted events from derived pause events",
      "Detects repeated approval loops and failure hotspots",
      "Generates evidence-backed recommendations for human review",
    ],
    windowTitle: "NEXORA · Process Mining Engine",
    kpis: [
      { label: "Window", value: "90 Days" },
      { label: "Batch Cap", value: "500 Runs" },
      { label: "Conformance", value: "Exact Ver" },
    ],
    flow: ["Workflow Started", "Task Completed", "Approval Returned", "Completed"],
    route: "/process-mining",
  },
  {
    id: "dependencies",
    label: "Dependency Graph",
    icon: Network,
    eyebrow: "CROSS-ENTITY IMPACT",
    title: "Trace upstream blockers and downstream impact",
    description: "Inspect verified relationships across departments, projects, tasks, workflows, executions, and approvals with circular-dependency rejection.",
    bullets: [
      "Detects blocked tasks and cross-department links",
      "Bounded BFS upstream/downstream impact traversal",
      "Critical-path estimation only when duration evidence exists",
    ],
    windowTitle: "NEXORA · Dependency Graph",
    kpis: [
      { label: "BFS Depth", value: "Max 20" },
      { label: "Cycle Check", value: "Enforced" },
      { label: "Member Scope", value: "Gated" },
    ],
    flow: ["Department", "Project", "Task (DEPENDS_ON)", "Workflow", "Approval"],
    route: "/dependency-graph",
  },
  {
    id: "twin",
    label: "Digital Twin",
    icon: Orbit,
    eyebrow: "MEASURED SIMULATION",
    title: "Model bounded what-if scenarios safely",
    description: "Combine your published workflow graph with up to 500 real executions to measure cycle times and test hypothetical time reductions.",
    bullets: [
      "Requires completed timing samples before simulation",
      "Bounded task-time (-50%) and approval-wait (-24h) inputs",
      "Explicitly hypothetical—never alters live records",
    ],
    windowTitle: "NEXORA · Digital Twin & Simulator",
    kpis: [
      { label: "Observation", value: "90 Days" },
      { label: "Task Cap", value: "-50%" },
      { label: "Approval Cap", value: "-24h" },
    ],
    flow: ["Published Graph", "Observed Runs", "Baseline", "What-If Scenario"],
    route: "/digital-twin",
  },
];

function LayoutIcon(props) {
  return <Layers3 {...props} />;
}

const BENTO_CAPABILITIES = [
  {
    icon: Workflow,
    title: "Workflow Automation",
    text: "Design, validate, and run business workflows with immutable published versions and sequential approvals.",
    miniLeft: "5 Node Types",
    miniRight: "Idempotent",
    to: "/workflows",
    wide: true,
  },
  {
    icon: GitBranch,
    title: "Process Mining Engine",
    text: "Discover how work actually flows, group execution variants, and detect median-baseline bottlenecks.",
    miniLeft: "Exact Version",
    miniRight: "500-Run Cap",
    to: "/process-mining",
    wide: true,
  },
  {
    icon: Network,
    title: "Organizational Dependency Graph",
    text: "Visualize verified relationships across departments, projects, tasks, workflows, and approvals.",
    miniLeft: "Cycle Guard",
    miniRight: "Impact BFS",
    to: "/dependency-graph",
  },
  {
    icon: Orbit,
    title: "Business Workflow Digital Twin",
    text: "Pair published workflow graphs with observed execution timings across a 90-day window.",
    miniLeft: "90d Window",
    miniRight: "Measured",
    to: "/digital-twin",
  },
  {
    icon: SlidersHorizontal,
    title: "What-If Decision Simulator",
    text: "Test bounded task-time and approval-wait assumptions against real execution baselines.",
    miniLeft: "Hypothetical",
    miniRight: "Non-mutating",
    to: "/simulator",
  },
  {
    icon: Activity,
    title: "Operational Intelligence",
    text: "Surface overdue tasks, 7-day stale work, pending approvals, and 30-day failed runs with evidence.",
    miniLeft: "Scoped",
    miniRight: "Evidence-first",
    to: "/intelligence",
  },
  {
    icon: FolderKanban,
    title: "Projects and Tasks",
    text: "Organize department-scoped projects, assignees, prerequisite dependencies, and append-only history.",
    miniLeft: "TaskHistory",
    miniRight: "RBAC",
    to: "/projects",
  },
  {
    icon: MessageSquareText,
    title: "Business Assistant",
    text: "Ask operational questions and receive deterministic, record-backed answers with source references.",
    miniLeft: "Scoped Q&A",
    miniRight: "Zero Hallucination",
    to: "/assistant",
  },
];

const INTELLIGENCE_PROCESS = [
  { name: "Observe", icon: Compass, summary: "Capture real tasks, history, executions, and approvals.", detail: "Collects persisted organizational records within strict tenant and department boundaries." },
  { name: "Detect", icon: Radar, summary: "Spot overdue, stale, and failed execution patterns.", detail: "Flags 7-day stale tasks, past-due items, pending approvals, and 30-day execution failures." },
  { name: "Analyze", icon: BarChart3, summary: "Understand bottlenecks, variants, and dependencies.", detail: "Computes median-baseline slowdowns, conformance deviations, and upstream/downstream blockers." },
  { name: "Simulate", icon: SlidersHorizontal, summary: "Test bounded what-if operational changes.", detail: "Models task-time and approval-wait reductions against measured Digital Twin baselines." },
  { name: "Recommend", icon: Sparkles, summary: "Surface deterministic, evidence-backed actions.", detail: "Generates transparent improvement prompts with affected execution IDs and human approval gates." },
  { name: "Optimize", icon: Workflow, summary: "Refine workflows and rules safely.", detail: "Publishes new immutable workflow versions and idempotent automation rules with audit trails." },
  { name: "Measure", icon: TrendingUp, summary: "Track completion and cycle-time progress.", detail: "Compares subsequent execution windows to verify whether changes improved throughput." },
];

function readTheme() {
  try {
    const value = window.localStorage.getItem("nexora-theme");
    return THEMES.includes(value) ? value : "light";
  } catch {
    return "light";
  }
}

export function LandingPage() {
  const [theme, setTheme] = useState(readTheme);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("workspace");
  const [activeStage, setActiveStage] = useState(0);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.bsTheme = theme === "light" ? "light" : "dark";
  }, [theme]);

  function chooseTheme(nextTheme) {
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    document.documentElement.dataset.bsTheme = nextTheme === "light" ? "light" : "dark";
    try {
      window.localStorage.setItem("nexora-theme", nextTheme);
    } catch {
      // Theme selection remains available for this session when storage is disabled.
    }
  }

  const currentShowcase = SHOWCASE_TABS.find((t) => t.id === activeTab) || SHOWCASE_TABS[0];
  const currentStage = INTELLIGENCE_PROCESS[activeStage] || INTELLIGENCE_PROCESS[0];

  return (
    <main className="landing-page nexora-landing" data-theme={theme}>
      <header className="lp-header">
        <div className="lp-header-inner">
          <Link className="lp-brand" to="/" aria-label="NEXORA home">
            <span className="lp-brand-mark"><Command size={16} strokeWidth={2.2} /></span>
            <span>NEXORA<span className="lp-brand-dot">.</span></span>
          </Link>

          <button
            className="lp-mobile-toggle"
            type="button"
            aria-label="Toggle navigation"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            {menuOpen ? <X size={19} /> : <Menu size={19} />}
          </button>

          <nav className={`lp-nav ${menuOpen ? "is-open" : ""}`} aria-label="Main navigation">
            <div className="lp-nav-links">
              <a href="#platform" onClick={() => setMenuOpen(false)}>Platform</a>
              <a href="#intelligence" onClick={() => setMenuOpen(false)}>Intelligence</a>
              <a href="#principles" onClick={() => setMenuOpen(false)}>Our Approach</a>
              <a href="#solutions" onClick={() => setMenuOpen(false)}>Solutions</a>
            </div>
            <div className="lp-nav-actions">
              <div className="lp-theme-picker" role="group" aria-label="Choose theme">
                <button type="button" aria-label="Light theme" aria-pressed={theme === "light"} onClick={() => chooseTheme("light")}><Sun size={14} /></button>
                <button type="button" aria-label="Dark theme" aria-pressed={theme === "dark"} onClick={() => chooseTheme("dark")}><Moon size={14} /></button>
                <button type="button" aria-label="Purple theme" aria-pressed={theme === "purple"} onClick={() => chooseTheme("purple")}><Sparkles size={14} /></button>
              </div>
              <Link className="lp-btn-ghost" to="/login" onClick={() => setMenuOpen(false)}>Sign In</Link>
              <Link className="lp-btn-primary" to="/register" onClick={() => setMenuOpen(false)}>Create Workspace <ArrowRight size={14} /></Link>
            </div>
          </nav>
        </div>
      </header>

      <section className="lp-hero">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
        >
          <div className="lp-eyebrow"><Sparkles size={12} /> OPERATIONAL INTELLIGENCE PLATFORM</div>
          <h1>Make Every Operation <span>Work Better.</span></h1>
          <p className="lp-hero-desc">
            One connected intelligence platform for your people, projects, workflows, and decisions.
          </p>
          <div className="lp-hero-actions">
            <Link className="lp-btn-primary" to="/register">Create Your Workspace <ArrowRight size={15} /></Link>
            <a className="lp-btn-outline" href="#platform">Explore the Platform</a>
          </div>
          <div className="lp-hero-checks" aria-label="Core capability pillars">
            <span><Check size={14} /> Workflows</span>
            <span><Check size={14} /> Operations</span>
            <span><Check size={14} /> Intelligence</span>
            <span><Check size={14} /> Decisions</span>
          </div>
        </motion.div>

        <motion.div
          className="lp-hub-stage"
          aria-label="NEXORA Intelligence Hub visualization"
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, delay: 0.08 }}
        >
          <svg className="lp-hub-svg" viewBox="0 0 600 460" aria-hidden="true">
            <circle cx="300" cy="230" r="158" fill="none" stroke="rgba(115,73,242,0.22)" strokeDasharray="6 6" />
            <circle cx="300" cy="230" r="108" fill="none" stroke="rgba(115,73,242,0.18)" />
            <line x1="120" y1="80" x2="300" y2="230" stroke="rgba(115,73,242,0.24)" />
            <line x1="480" y1="80" x2="300" y2="230" stroke="rgba(115,73,242,0.24)" />
            <line x1="120" y1="380" x2="300" y2="230" stroke="rgba(115,73,242,0.24)" />
            <line x1="480" y1="380" x2="300" y2="230" stroke="rgba(115,73,242,0.24)" />
          </svg>

          <div className="lp-hub-core">
            <Command size={28} strokeWidth={2.2} />
            <strong>NEXORA</strong>
            <small>Intelligence Hub</small>
          </div>

          <div className="lp-float-panel lp-panel-tl">
            <div className="lp-float-panel-head"><BarChart3 size={14} /> Operational Dashboard</div>
            <div className="lp-mini-bars">
              <i style={{ height: "45%" }} /><i style={{ height: "72%" }} /><i style={{ height: "58%" }} /><i style={{ height: "90%" }} />
            </div>
          </div>

          <div className="lp-float-panel lp-panel-tr">
            <div className="lp-float-panel-head"><GitBranch size={14} /> Process Mining</div>
            <div className="lp-mini-nodes"><span>Start</span><span>→</span><span>Variant</span></div>
          </div>

          <div className="lp-float-panel lp-panel-bl">
            <div className="lp-float-panel-head"><Workflow size={14} /> Workflow Builder</div>
            <div className="lp-mini-nodes"><span>Task</span><span>→</span><span>Approval</span></div>
          </div>

          <div className="lp-float-panel lp-panel-br">
            <div className="lp-float-panel-head"><Network size={14} /> Dependency Graph</div>
            <div className="lp-mini-nodes"><span>Dept</span><span>→</span><span>Impact</span></div>
          </div>

          <span className="lp-orbit-pill pill-observe">Observe</span>
          <span className="lp-orbit-pill pill-detect">Detect</span>
          <span className="lp-orbit-pill pill-analyze">Analyze</span>
          <span className="lp-orbit-pill pill-simulate">Simulate</span>
          <span className="lp-orbit-pill pill-recommend">Recommend</span>
          <span className="lp-orbit-pill pill-optimize">Optimize</span>
          <span className="lp-orbit-pill pill-measure">Measure</span>
        </motion.div>
      </section>

      <section className="lp-section" id="preview">
        <div className="lp-section-head">
          <div>
            <div className="lp-eyebrow">PRODUCT SHOWCASE</div>
            <h2>Explore the NEXORA Platform</h2>
          </div>
          <p>A unified workspace bringing operations, workflows, process mining, and dependency analysis together.</p>
        </div>

        <div className="lp-showcase-frame">
          <div className="lp-showcase-tabs" role="tablist" aria-label="NEXORA platform views">
            {SHOWCASE_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = tab.id === currentShowcase.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`lp-showcase-tab ${active ? "active" : ""}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <Icon size={14} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="lp-showcase-stage" role="tabpanel">
            <div className="lp-app-window">
              <div className="lp-window-bar">
                <span className="lp-window-dots"><i /><i /><i /></span>
                <span>{currentShowcase.windowTitle}</span>
              </div>
              <div className="lp-window-body">
                <div className="lp-window-kpis">
                  {currentShowcase.kpis.map((kpi) => (
                    <div className="lp-window-kpi" key={kpi.label}>
                      <span>{kpi.label}</span>
                      <strong>{kpi.value}</strong>
                    </div>
                  ))}
                </div>
                <div className="lp-window-flow">
                  {currentShowcase.flow.map((node, index) => (
                    <span key={node} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <span className={`lp-flow-chip ${index === 1 ? "highlight" : ""}`}>{node}</span>
                      {index < currentShowcase.flow.length - 1 && <ArrowRight size={12} />}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="lp-showcase-copy">
              <div className="lp-eyebrow">{currentShowcase.eyebrow}</div>
              <h3>{currentShowcase.title}</h3>
              <p>{currentShowcase.description}</p>
              <ul className="lp-check-list">
                {currentShowcase.bullets.map((bullet) => (
                  <li key={bullet}><Check size={14} /><span>{bullet}</span></li>
                ))}
              </ul>
              <Link className="lp-btn-outline" to={currentShowcase.route}>
                Open {currentShowcase.label} <ArrowUpRight size={14} />
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="lp-section" id="platform">
        <div className="lp-section-head">
          <div>
            <div className="lp-eyebrow">CORE CAPABILITIES</div>
            <h2>Everything You Need for Intelligent Operations</h2>
          </div>
          <p>Eight integrated modules built on one multi-tenant MERN architecture—never fabricated data.</p>
        </div>

        <div className="lp-bento-grid">
          {BENTO_CAPABILITIES.map(({ icon: Icon, title, text, miniLeft, miniRight, to, wide }) => (
            <Link className={`lp-bento-card ${wide ? "wide" : ""}`} to={to} key={title}>
              <div>
                <span className="lp-bento-icon"><Icon size={18} /></span>
              </div>
              <div>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
              <div className="lp-bento-mini">
                <span>{miniLeft}</span>
                <span>{miniRight} <ArrowUpRight size={12} /></span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="lp-section" id="intelligence">
        <div className="lp-section-head">
          <div>
            <div className="lp-eyebrow">THE INTELLIGENCE PROCESS</div>
            <h2>From Operations to Better Decisions</h2>
          </div>
          <p>A continuous 7-stage loop connecting observed execution with measurable improvements.</p>
        </div>

        <div className="lp-process-track" role="tablist" aria-label="Intelligence process stages">
          {INTELLIGENCE_PROCESS.map((stage, index) => {
            const Icon = stage.icon;
            const active = index === activeStage;
            return (
              <button
                key={stage.name}
                type="button"
                role="tab"
                aria-selected={active}
                className={`lp-process-node ${active ? "active" : ""}`}
                onClick={() => setActiveStage(index)}
              >
                <span className="lp-bento-icon"><Icon size={16} /></span>
                <strong>{stage.name}</strong>
                <small>{stage.summary}</small>
              </button>
            );
          })}
        </div>

        <div className="lp-process-detail" role="region" aria-live="polite">
          <div>
            <strong>{String(activeStage + 1).padStart(2, "0")} · {currentStage.name}</strong> — {currentStage.detail}
          </div>
        </div>
      </section>

      <section className="lp-section" id="solutions">
        <div className="lp-section-head">
          <div>
            <div className="lp-eyebrow">SOLUTIONS</div>
            <h2>Built for Companies and Colleges</h2>
          </div>
          <p>One configurable platform adapting terminology, roles, and workflows to your organization type.</p>
        </div>

        <div className="lp-solutions-grid">
          <article className="lp-solution-card">
            <div>
              <div className="lp-eyebrow">COMPANIES</div>
              <h3>For Companies</h3>
              <p>Connect departments, employees, projects, workflows, and approvals in one operational platform.</p>
              <ul className="lp-check-list">
                <li><Check size={14} /><span>Department operations &amp; task dependencies</span></li>
                <li><Check size={14} /><span>Workflow automation &amp; overdue scheduling</span></li>
              </ul>
            </div>
            <div className="lp-solution-art" aria-hidden="true"><Building2 size={46} strokeWidth={1.5} /></div>
          </article>

          <article className="lp-solution-card">
            <div>
              <div className="lp-eyebrow">COLLEGES</div>
              <h3>For Colleges</h3>
              <p>Coordinate departments, faculty operations, administrative projects, and institutional workflows.</p>
              <ul className="lp-check-list">
                <li><Check size={14} /><span>HOD &amp; faculty departmental isolation</span></li>
                <li><Check size={14} /><span>Sequential approvals &amp; audit trails</span></li>
              </ul>
            </div>
            <div className="lp-solution-art" aria-hidden="true"><GraduationCap size={46} strokeWidth={1.5} /></div>
          </article>
        </div>
      </section>

      <section className="lp-section" id="principles">
        <div className="lp-principles-box">
          <span className="lp-bento-icon"><CircleHelp size={18} /></span>
          <div>
            <strong>Evidence before advice.</strong>
            <p>When data is missing, NEXORA says so. Your intelligence should be as trustworthy as your decisions depend on it.</p>
          </div>
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-final-cta">
          <div>
            <h2>Your Organization. One Connected Intelligence.</h2>
            <p>Bring your operations into context and make better decisions with NEXORA.</p>
          </div>
          <div className="lp-hero-actions">
            <Link className="lp-cta-white" to="/register">Launch Workspace <ArrowRight size={15} /></Link>
            <Link className="lp-cta-glass" to="/login">Sign In</Link>
          </div>
        </div>
      </section>

      <footer className="lp-footer">
        <div className="lp-footer-grid">
          <div className="lp-footer-col">
            <Link className="lp-brand" to="/" aria-label="NEXORA home">
              <span className="lp-brand-mark"><Command size={15} /></span>
              <span>NEXORA<span className="lp-brand-dot">.</span></span>
            </Link>
            <p style={{ marginTop: 10, fontSize: 12, color: "var(--lp-muted)", lineHeight: 1.6 }}>
              One Platform. Smarter Operations. Better Decisions.
            </p>
          </div>
          <div className="lp-footer-col">
            <strong>Platform</strong>
            <a href="#platform">Core Capabilities</a>
            <a href="#preview">Product Showcase</a>
            <a href="#solutions">Solutions</a>
          </div>
          <div className="lp-footer-col">
            <strong>Intelligence</strong>
            <Link to="/process-mining">Process Mining</Link>
            <Link to="/dependency-graph">Dependency Graph</Link>
            <Link to="/digital-twin">Digital Twin</Link>
          </div>
          <div className="lp-footer-col">
            <strong>Account</strong>
            <Link to="/register">Create Workspace</Link>
            <Link to="/login">Sign In</Link>
            <a href="#principles">Our Approach</a>
          </div>
        </div>
        <div className="lp-footer-bottom">
          <span>NEXORA — Intelligent Business Operations &amp; Workflow Automation Platform</span>
          <span>Local-first verified operational intelligence</span>
        </div>
      </footer>
    </main>
  );
}
