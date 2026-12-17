import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { LandingPage } from "../features/landing/LandingPage.jsx";
import { WorkspacePage } from "../features/workspace/WorkspacePage.jsx";
import { NotFoundPage } from "../features/system/NotFoundPage.jsx";
import { AuthPage } from "../features/auth/AuthPage.jsx";
import { RequireSession } from "../features/auth/RequireSession.jsx";
import { OnboardingPage } from "../features/organizations/OnboardingPage.jsx";
import { OrganizationProfilePage } from "../features/organizations/OrganizationProfilePage.jsx";
import { DepartmentsPage } from "../features/operations/DepartmentsPage.jsx";
import { PeoplePage, RolesPage, NotificationsPage } from "../features/operations/OperationsPages.jsx";
import { InviteAcceptancePage } from "../features/auth/InviteAcceptancePage.jsx";
import { ProjectsPage } from "../features/operations/ProjectsPage.jsx";
import { TasksPage } from "../features/operations/TasksPage.jsx";
import { TaskDetailsPage } from "../features/operations/TaskDetailsPage.jsx";
import { WorkflowsPage } from "../features/workflows/WorkflowsPage.jsx";
import { ApprovalsPage } from "../features/approvals/ApprovalsPage.jsx";
import { AutomationsPage } from "../features/automations/AutomationsPage.jsx";
import { IntelligencePage } from "../features/intelligence/IntelligencePage.jsx";
import { useSessionStore } from "../state/sessionStore.js";
const DigitalTwinPage = lazy(() => import("../features/intelligence/DigitalTwinPage.jsx")
  .then((module) => ({ default: module.DigitalTwinPage })));
const ProcessMiningPage = lazy(() => import("../features/intelligence/ProcessMiningPage.jsx")
  .then((module) => ({ default: module.ProcessMiningPage })));
const DependencyGraphPage = lazy(() => import("../features/intelligence/DependencyGraphPage.jsx")
  .then((module) => ({ default: module.DependencyGraphPage })));
const WorkflowEditorPage = lazy(() => import("../features/workflows/WorkflowEditorPage.jsx")
  .then((module) => ({ default: module.WorkflowEditorPage })));
const WorkflowExecutionsPage = lazy(() => import("../features/workflows/WorkflowExecutionsPage.jsx")
  .then((module) => ({ default: module.WorkflowExecutionsPage })));
const ReportsPage = lazy(() => import("../features/reports/ReportsPage.jsx")
  .then((module) => ({ default: module.ReportsPage })));
const AssistantPage = lazy(() => import("../features/assistant/AssistantPage.jsx")
  .then((module) => ({ default: module.AssistantPage })));
const SettingsPage = lazy(() => import("../features/settings/SettingsPage.jsx")
  .then((module) => ({ default: module.SettingsPage })));

function ThemeSynchronizer() {
  const theme = useSessionStore((state) => state.user?.preferences?.theme);
  useEffect(() => {
    let activeTheme = theme;
    if (!["dark", "light", "purple"].includes(activeTheme)) {
      try {
        activeTheme = window.localStorage.getItem("nexora-theme");
      } catch {
        activeTheme = "dark";
      }
    }
    if (!["dark", "light", "purple"].includes(activeTheme)) activeTheme = "dark";
    document.documentElement.dataset.theme = activeTheme;
    document.documentElement.dataset.bsTheme = activeTheme === "light" ? "light" : "dark";
    try {
      window.localStorage.setItem("nexora-theme", activeTheme);
    } catch {
      // The active theme still applies for this session when storage is disabled.
    }
  }, [theme]);
  return null;
}

export default function App() {
  return (
    <BrowserRouter>
      <ThemeSynchronizer />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/invite/accept" element={<InviteAcceptancePage />} />
        <Route path="/workspace" element={<RequireSession><WorkspacePage /></RequireSession>} />
        <Route path="/onboarding" element={<RequireSession><OnboardingPage /></RequireSession>} />
        <Route path="/organization" element={<RequireSession><OrganizationProfilePage /></RequireSession>} />
        <Route path="/departments" element={<RequireSession><DepartmentsPage /></RequireSession>} />
        <Route path="/people" element={<RequireSession><PeoplePage /></RequireSession>} />
        <Route path="/roles" element={<RequireSession><RolesPage /></RequireSession>} />
        <Route path="/notifications" element={<RequireSession><NotificationsPage /></RequireSession>} />
        <Route path="/projects" element={<RequireSession><ProjectsPage /></RequireSession>} />
        <Route path="/tasks" element={<RequireSession><TasksPage /></RequireSession>} />
        <Route path="/tasks/:taskId" element={<RequireSession><TaskDetailsPage /></RequireSession>} />
        <Route path="/workflows" element={<RequireSession><WorkflowsPage /></RequireSession>} />
        <Route path="/approvals" element={<RequireSession><ApprovalsPage /></RequireSession>} />
        <Route path="/approvals/:requestId" element={<RequireSession><ApprovalsPage /></RequireSession>} />
        <Route path="/automations" element={<RequireSession><AutomationsPage /></RequireSession>} />
        <Route path="/intelligence" element={<RequireSession><IntelligencePage /></RequireSession>} />
        <Route path="/intelligence/:view" element={<RequireSession><IntelligencePage /></RequireSession>} />
        <Route path="/reports" element={<RequireSession><Suspense fallback={<div className="table-state" role="status">Loading reports…</div>}><ReportsPage /></Suspense></RequireSession>} />
        <Route path="/assistant" element={<RequireSession><Suspense fallback={<div className="table-state" role="status">Loading assistant…</div>}><AssistantPage /></Suspense></RequireSession>} />
        <Route path="/settings" element={<RequireSession><Suspense fallback={<div className="table-state" role="status">Loading profile settings…</div>}><SettingsPage /></Suspense></RequireSession>} />
        <Route path="/digital-twin" element={<RequireSession><Suspense fallback={<div className="table-state" role="status">Loading workflow digital twin…</div>}><DigitalTwinPage /></Suspense></RequireSession>} />
        <Route path="/process-mining" element={<RequireSession><Suspense fallback={<div className="table-state" role="status">Loading process mining…</div>}><ProcessMiningPage /></Suspense></RequireSession>} />
        <Route path="/dependency-graph" element={<RequireSession><Suspense fallback={<div className="table-state" role="status">Loading dependency graph…</div>}><DependencyGraphPage /></Suspense></RequireSession>} />
        <Route path="/simulator" element={<RequireSession><Suspense fallback={<div className="table-state" role="status">Loading what-if simulator…</div>}><DigitalTwinPage mode="simulator" /></Suspense></RequireSession>} />
        <Route path="/workflows/:workflowId/edit" element={<RequireSession><Suspense fallback={<div className="table-state" role="status">Loading workflow editor…</div>}><WorkflowEditorPage /></Suspense></RequireSession>} />
        <Route path="/workflows/:workflowId/executions" element={<RequireSession><Suspense fallback={<div className="table-state" role="status">Loading execution history…</div>}><WorkflowExecutionsPage /></Suspense></RequireSession>} />
        <Route path="/workflows/:workflowId/executions/:executionId" element={<RequireSession><Suspense fallback={<div className="table-state" role="status">Loading execution history…</div>}><WorkflowExecutionsPage /></Suspense></RequireSession>} />
        <Route path="/app" element={<Navigate to="/workspace" replace />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}

