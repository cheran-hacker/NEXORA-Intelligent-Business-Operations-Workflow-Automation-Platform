import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Building2,
  Check,
  ChevronDown,
  CircleHelp,
  Command,
  GitBranch,
  Layers3,
  Menu,
  Moon,
  Network,
  Sparkles,
  Sun,
  Workflow,
} from "lucide-react";

const THEMES = ["dark", "light", "purple"];

const modules = [
  { icon: Building2, name: "Organization", text: "Connect people, teams, and the structure behind your work." },
  { icon: Workflow, name: "Workflows", text: "See how work moves, then shape better ways to move it." },
  { icon: BarChart3, name: "Operational intelligence", text: "Turn real activity into clear, evidence-backed decisions." },
  { icon: Network, name: "Digital twin", text: "Understand workflow health through actual execution data." },
];

function readTheme() {
  try {
    const value = window.localStorage.getItem("nexora-theme");
    return THEMES.includes(value) ? value : "dark";
  } catch {
    return "dark";
  }
}

export function LandingPage() {
  const [theme, setTheme] = useState(readTheme);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  function chooseTheme(nextTheme) {
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    try {
      window.localStorage.setItem("nexora-theme", nextTheme);
    } catch {
      // Theme selection remains available for this session when storage is disabled.
    }
  }

  return (
    <main className="landing-page" data-theme={theme}>
      <header className="site-header">
        <Link className="brand-lockup" to="/" aria-label="NEXORA home">
          <span className="brand-mark"><Command size={17} strokeWidth={2.2} /></span>
          <span>NEXORA<span className="brand-period">.</span></span>
        </Link>
        <button
          className="mobile-menu-toggle"
          type="button"
          aria-label="Toggle navigation"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          <Menu size={21} />
        </button>
        <nav className={`main-nav ${menuOpen ? "is-open" : ""}`} aria-label="Main navigation">
          <a href="#platform" onClick={() => setMenuOpen(false)}>Platform</a>
          <a href="#intelligence" onClick={() => setMenuOpen(false)}>Intelligence</a>
          <a href="#principles" onClick={() => setMenuOpen(false)}>Our approach</a>
          <div className="theme-picker" role="group" aria-label="Choose theme">
            <button type="button" aria-label="Light theme" aria-pressed={theme === "light"} onClick={() => chooseTheme("light")}><Sun size={15} /></button>
            <button type="button" aria-label="Dark theme" aria-pressed={theme === "dark"} onClick={() => chooseTheme("dark")}><Moon size={15} /></button>
            <button type="button" aria-label="Purple theme" aria-pressed={theme === "purple"} onClick={() => chooseTheme("purple")}><Sparkles size={15} /></button>
          </div>
          <Link className="landing-login" to="/login">Sign in</Link>
          <Link className="button button-outline header-login" to="/register">Create workspace <ArrowUpRight size={14} /></Link>
        </nav>
      </header>

      <section className="hero-section">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-pulse" /> INTELLIGENCE FOR THE WAY WORK WORKS</div>
          <h1>Make every<br />operation <span>work better.</span></h1>
          <p className="hero-description">
            One connected view of your organization, workflows, and the signals that help you improve them.
          </p>
          <div className="hero-actions">
            <Link className="button button-primary" to="/register">Create your workspace <ArrowRight size={16} /></Link>
            <a className="text-link" href="#platform">See how it works <ArrowDownRight size={16} /></a>
          </div>
          <div className="hero-footnote"><Check size={14} /> Built around your real operational data</div>
        </div>
        <div className="hero-visual" aria-label="Illustration of the NEXORA operational intelligence loop">
          <div className="visual-orbit orbit-outer" />
          <div className="visual-orbit orbit-inner" />
          <div className="visual-grid" />
          <div className="visual-center">
            <div className="center-glyph"><Layers3 size={29} strokeWidth={1.5} /></div>
            <span>YOUR OPERATIONS</span>
            <strong>Connected.<br />Understandable.</strong>
          </div>
          <div className="orbit-node node-observe"><span className="node-icon"><BarChart3 size={16} /></span><span>Observe</span></div>
          <div className="orbit-node node-analyze"><span className="node-icon"><GitBranch size={16} /></span><span>Analyze</span></div>
          <div className="orbit-node node-optimize"><span className="node-icon"><Sparkles size={16} /></span><span>Optimize</span></div>
          <div className="orbit-node node-measure"><span className="node-icon"><Workflow size={16} /></span><span>Measure</span></div>
          <div className="visual-caption"><span className="caption-dot" /> OPERATIONAL INTELLIGENCE LOOP</div>
        </div>
      </section>

      <div className="signal-strip" aria-label="Platform principles">
        <span>ONE PLATFORM</span><i />
        <span>REAL OPERATIONAL SIGNALS</span><i />
        <span>BETTER DECISIONS</span><i />
        <span>MEASURABLE PROGRESS</span>
      </div>

      <section className="platform-section" id="platform">
        <div className="section-heading">
          <div>
            <div className="eyebrow section-eyebrow">A CLEARER VIEW OF THE WHOLE</div>
            <h2>Operations, in <span>context.</span></h2>
          </div>
          <p>Bring people, projects, and processes together. Discover what is happening before deciding what to change.</p>
        </div>
        <div className="module-grid">
          {modules.map(({ icon: Icon, name, text }, index) => (
            <article className="module-card" key={name}>
              <div className="module-card-top"><span className="module-icon"><Icon size={19} /></span><span className="module-number">0{index + 1}</span></div>
              <h3>{name}</h3>
              <p>{text}</p>
              <span className="card-arrow"><ArrowUpRight size={16} /></span>
            </article>
          ))}
        </div>
      </section>

      <section className="loop-section" id="intelligence">
        <div className="loop-copy">
          <div className="eyebrow section-eyebrow">THE OPERATIONAL INTELLIGENCE LOOP</div>
          <h2>Insight is a cycle.<br /><span>Not a snapshot.</span></h2>
          <p>NEXORA connects what your organization observes with the changes it makes, then measures what happened next. Recommendations are tied to evidence—not invented activity.</p>
          <a className="text-link" href="#principles">Explore our principles <ArrowRight size={15} /></a>
        </div>
        <div className="loop-steps">
          {["Observe", "Detect", "Analyze", "Simulate", "Recommend", "Optimize", "Measure"].map((step, index) => (
            <div className="loop-step" key={step}>
              <span className={`step-dot ${index === 0 ? "active" : ""}`}>{String(index + 1).padStart(2, "0")}</span>
              <span>{step}</span>
              {index < 6 && <ChevronDown className="step-chevron" size={14} />}
            </div>
          ))}
        </div>
      </section>

      <section className="principles-section" id="principles">
        <div className="principles-callout">
          <span className="callout-icon"><CircleHelp size={18} /></span>
          <div><strong>Evidence before advice.</strong><p>When data is missing, NEXORA says so. Your intelligence should be as trustworthy as your decisions depend on it.</p></div>
          <span className="callout-decoration">N.</span>
        </div>
      </section>

      <footer className="site-footer">
        <Link className="brand-lockup" to="/" aria-label="NEXORA home">
          <span className="brand-mark"><Command size={15} /></span><span>NEXORA<span className="brand-period">.</span></span>
        </Link>
        <span className="footer-tagline">One Platform. Smarter Operations. Better Decisions.</span>
        <span className="footer-note">Intelligent business operations &amp; workflow automation platform</span>
      </footer>
    </main>
  );
}

