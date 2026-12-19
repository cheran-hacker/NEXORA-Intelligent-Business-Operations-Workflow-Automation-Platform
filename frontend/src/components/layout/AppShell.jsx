import { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Activity, Bell, Building2, Command, ContactRound, FolderKanban, GitBranch, ListChecks, LogOut, Moon, Network, PanelLeftClose, PanelLeftOpen, Search, Settings2, ShieldCheck, Sun, Workflow, ClipboardCheck, Orbit, BarChart3, Sparkles } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useSessionStore } from "../../state/sessionStore.js";
import "../../styles/dashboard.css";

const navigation = [
  { to: "/workspace", label: "Overview", permission: null, icon: Command },
  { to: "/organization", label: "Organization profile", permission: "organization:read", icon: Building2 },
  { to: "/departments", label: "Departments", permission: "departments:read", icon: Building2 },
  { to: "/people", label: "People", permission: "members:read", icon: ContactRound },
  { to: "/roles", label: "Roles & permissions", permission: "roles:manage", icon: ShieldCheck },
  { to: "/projects", label: "Projects", permission: "projects:read", icon: FolderKanban },
  { to: "/tasks", label: "Tasks", permission: "tasks:read", icon: ListChecks },
  { to: "/workflows", label: "Workflows", permission: "workflows:read", icon: GitBranch },
  { to: "/approvals", label: "Approvals", permission: "approvals:read", icon: ClipboardCheck },
  { to: "/automations", label: "Automations", permission: "automations:manage", icon: Workflow },
  { to: "/intelligence", label: "Intelligence", permission: "intelligence:read", icon: Activity },
  { to: "/process-mining", label: "Process mining", permission: "intelligence:read", icon: GitBranch },
  { to: "/dependency-graph", label: "Dependency graph", permission: "intelligence:read", icon: Network },
  { to: "/digital-twin", label: "Workflow twin", permission: "intelligence:read", icon: Orbit },
  { to: "/reports", label: "Reports & analytics", permission: "intelligence:read", icon: BarChart3 },
  { to: "/assistant", label: "Business assistant", permission: "intelligence:read", icon: Sparkles },
  { to: "/notifications", label: "Notifications", permission: "notifications:read", icon: Bell },
  { to: "/settings", label: "Profile & settings", permission: null, icon: Settings2 },
];

export function AppShell({ title, children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useSessionStore((state) => state.user);
  const organizations = useSessionStore((state) => state.organizations);
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const setActiveOrganization = useSessionStore((state) => state.setActiveOrganization);
  const logout = useSessionStore((state) => state.logout);
  const organization = organizations.find((item) => item.id === organizationId);
  const permissions = organization?.permissions || [];
  const visibleNavigation = useMemo(
    () => navigation.filter((item) => !item.permission || permissions.includes(item.permission)),
    [permissions],
  );
  const active = visibleNavigation.find((item) => location.pathname === item.to || location.pathname.startsWith(`${item.to}/`));

  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem("nexora-sidebar-collapsed") === "true";
    } catch {
      return false;
    }
  });
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const reduceMotion = useReducedMotion();
  const [activeTheme, setActiveTheme] = useState(() => {
    try {
      const stored = window.localStorage.getItem("nexora-theme");
      if (["light", "dark", "purple"].includes(stored)) return stored;
    } catch {
      // Ignore storage access restrictions.
    }
    return document.documentElement.dataset.theme || "dark";
  });

  useEffect(() => {
    const prefTheme = user?.preferences?.theme;
    if (["light", "dark", "purple"].includes(prefTheme)) {
      setActiveTheme(prefTheme);
    }
  }, [user?.preferences?.theme]);

  function selectTheme(nextTheme) {
    setActiveTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    document.documentElement.dataset.bsTheme = nextTheme === "light" ? "light" : "dark";
    try {
      window.localStorage.setItem("nexora-theme", nextTheme);
    } catch {
      // Ignore storage access restrictions.
    }
  }

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setQuickJumpOpen((open) => !open);
        setQuickQuery("");
      } else if (event.key === "Escape") {
        setQuickJumpOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("nexora-sidebar-collapsed", String(next));
      } catch {
        // Ignore storage restrictions.
      }
      return next;
    });
  };

  const quickMatches = useMemo(() => {
    const term = quickQuery.trim().toLowerCase();
    if (!term) return visibleNavigation;
    return visibleNavigation.filter((item) => item.label.toLowerCase().includes(term));
  }, [quickQuery, visibleNavigation]);

  return (
    <div className={`workspace-frame ${collapsed ? "sidebar-collapsed" : ""}`}>
      <aside className="workspace-sidebar">
        <div className="sidebar-brand-row">
          <Link className="brand-lockup workspace-brand" to="/" title="NEXORA Home">
            <span className="brand-mark"><Command size={16} /></span>
            {!collapsed && <span>NEXORA<span className="brand-period">.</span></span>}
          </Link>
          <button
            type="button"
            className="icon-button sidebar-collapse-btn"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            onClick={toggleCollapsed}
          >
            {collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
          </button>
        </div>
        {!collapsed && (
          <div className="org-switcher" aria-label="Organization">
            <span className="org-avatar">{organization?.name?.slice(0, 1) || "N"}</span>
            {organizations.length > 1 ? (
              <select aria-label="Active organization" value={organizationId || ""} onChange={(event) => setActiveOrganization(event.target.value)}>
                {organizations.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
              </select>
            ) : <span><strong>{organization?.name || "Workspace"}</strong><small>{organization?.type === "college" ? "Educational institution" : "Company"}</small></span>}
            {permissions.includes("organization:read")
              ? <Link className="icon-button" to="/organization" aria-label="Organization profile" title="Organization profile"><Settings2 size={14} /></Link>
              : <Settings2 size={15} />}
          </div>
        )}
        {!collapsed && <div className="sidebar-label">WORKSPACE</div>}
        {visibleNavigation.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              className={`sidebar-link ${active?.to === item.to ? "active" : ""}`}
              to={item.to}
              key={item.to}
              title={item.label}
              aria-label={item.label}
            >
              {active?.to === item.to && !collapsed ? <span className="nav-indicator" /> : <Icon size={15} />}
              {!collapsed && <span>{item.label}</span>}
            </Link>
          );
        })}
        {!collapsed && <div className="sidebar-section-note">Operational signals appear as your organization records real work.</div>}
        <div className="sidebar-bottom">
          <div className="sidebar-user">
            <Link className="user-avatar" to="/settings" title="Profile & settings" aria-label="Profile and settings">
              {user?.displayName?.slice(0, 1) || "N"}
            </Link>
            {!collapsed && <span><strong>{user?.displayName}</strong><small>{user?.email}</small></span>}
            <button type="button" className="icon-button logout-button" aria-label="Sign out" title="Sign out" onClick={() => void logout()}><LogOut size={14} /></button>
          </div>
        </div>
      </aside>

      <main className="workspace-main">
        <header className="workspace-topbar">
          <div className="breadcrumbs">{organization?.name || "Workspace"} <span>/</span> <strong>{title}</strong></div>
          <div className="topbar-actions">
            <button
              type="button"
              className="search-trigger"
              aria-label="Quick jump to module"
              onClick={() => { setQuickQuery(""); setQuickJumpOpen(true); }}
            >
              <Search size={15} /><span>Quick jump</span><kbd>⌘ K</kbd>
            </button>
            <div className="topbar-theme-picker" role="group" aria-label="Workspace theme">
              <button type="button" aria-label="Light theme" aria-pressed={activeTheme === "light"} onClick={() => selectTheme("light")} title="Light theme"><Sun size={14} /></button>
              <button type="button" aria-label="Dark theme" aria-pressed={activeTheme === "dark"} onClick={() => selectTheme("dark")} title="Dark theme"><Moon size={14} /></button>
              <button type="button" aria-label="Purple theme" aria-pressed={activeTheme === "purple"} onClick={() => selectTheme("purple")} title="Purple theme"><Sparkles size={14} /></button>
            </div>
            {permissions.includes("notifications:read") && <Link className="icon-button" aria-label="Notifications" title="Notifications" to="/notifications"><Bell size={17} /></Link>}
            <Link className="topbar-profile-pill" to="/settings" aria-label="Profile and settings" title="Profile & settings">
              <span className="user-avatar topbar-avatar">{user?.displayName?.slice(0, 1) || "N"}</span>
              <span>
                <strong>{user?.displayName || "Workspace Member"}</strong>
                <small>{organization?.role || "Member"}</small>
              </span>
            </Link>
          </div>
        </header>
        <section className="workspace-content">
          <motion.div
            key={location.pathname}
            initial={reduceMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
          >
            {children}
          </motion.div>
          <footer className="workspace-footer"><span>NEXORA</span><span>Operational intelligence, grounded in your data.</span></footer>
        </section>
        <nav className="mobile-workspace-nav" aria-label="Workspace navigation">
          {visibleNavigation.map((item) => {
            const Icon = item.icon;
            return <Link key={item.to} className={active?.to === item.to ? "active" : ""} to={item.to}><Icon size={17} /><span>{item.label}</span></Link>;
          })}
        </nav>
      </main>

      {quickJumpOpen && (
        <div className="quick-jump-backdrop" role="presentation" onClick={() => setQuickJumpOpen(false)}>
          <div className="quick-jump-dialog" role="dialog" aria-modal="true" aria-label="Quick jump to workspace module" onClick={(e) => e.stopPropagation()}>
            <div className="quick-jump-input-row">
              <Search size={15} />
              <input
                type="text"
                autoFocus
                placeholder="Jump to an authorized module..."
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && quickMatches[0]) {
                    setQuickJumpOpen(false);
                    navigate(quickMatches[0].to);
                  }
                }}
              />
              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setQuickJumpOpen(false)}>Esc</button>
            </div>
            <ul className="quick-jump-list">
              {quickMatches.length === 0 ? (
                <li className="quick-jump-empty">No matching modules in your permissions.</li>
              ) : (
                quickMatches.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.to}>
                      <button
                        type="button"
                        className="quick-jump-item"
                        onClick={() => {
                          setQuickJumpOpen(false);
                          navigate(item.to);
                        }}
                      >
                        <Icon size={15} />
                        <span>{item.label}</span>
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
