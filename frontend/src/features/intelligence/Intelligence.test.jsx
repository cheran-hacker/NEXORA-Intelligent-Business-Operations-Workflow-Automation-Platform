import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IntelligencePage } from "./IntelligencePage.jsx";
import { intelligenceApi } from "./intelligenceApi.js";

vi.mock("../../state/sessionStore.js", () => ({
  useSessionStore: (selector) => selector({
    activeOrganizationId: "org-a",
    organizations: [{ id: "org-a", name: "Example College", type: "college", permissions: ["intelligence:read", "members:manage"] }],
    user: { displayName: "Admin", email: "admin@example.test" },
    setActiveOrganization: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("../../api/client.js", () => ({
  getApiError: (error) => error?.message || "Unable to load operational intelligence.",
  apiClient: { get: vi.fn() },
}));

vi.mock("./intelligenceApi.js", () => ({
  intelligenceApi: { overview: vi.fn() },
}));

const overview = {
  generatedAt: "2026-06-10T12:00:00.000Z",
  analysisWindows: { staleTaskDays: 7, failedRunDays: 30 },
  summary: {
    openTasks: 2,
    overdueTasks: 1,
    staleTasks: 0,
    unassignedTasks: 0,
    pendingApprovals: 1,
    failedWorkflowRuns: 0,
    failedAutomationRuns: 0,
  },
  departments: [{ id: "dept-a", name: "Operations", openTasks: 2, overdueTasks: 1, staleTasks: 0, unassignedTasks: 0, pendingApprovals: 1, failedWorkflowRuns: 0, failedAutomationRuns: 0 }],
  workforceAvailable: true,
  workforce: [{ membershipId: "member-a", name: "A. Member", departmentId: "dept-a", departmentName: "Operations", openTasks: 2, overdueTasks: 1, staleTasks: 0 }],
  findings: [{
    id: "overdue-tasks",
    type: "friction",
    severity: "medium",
    title: "Open tasks are past due",
    description: "Tasks with a due date before the analysis time and a status other than done.",
    count: 1,
    evidence: [{ id: "task-a", resourceType: "task", title: "Budget review", departmentName: "Operations", status: "todo", dueDate: "2026-06-01T00:00:00.000Z" }],
    recommendation: "Review these tasks and update their priority, due date, or owner based on current commitments.",
    href: "/tasks",
  }],
};

function renderPage(path = "/intelligence") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/intelligence/:view?" element={<IntelligencePage />} /></Routes>
    </MemoryRouter>,
  );
}

describe("operational intelligence pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    intelligenceApi.overview.mockResolvedValue(overview);
  });
  afterEach(() => vi.restoreAllMocks());

  it("renders real summary counts and evidence-backed findings", async () => {
    renderPage();
    expect(screen.getByRole("status")).toHaveTextContent(/analyzing current operational records/i);
    expect(await screen.findByText("Budget review")).toBeInTheDocument();
    expect(screen.getAllByText("2").length).toBeGreaterThan(0);
    expect(screen.getByText(/1 of 1 matching records shown/i)).toBeInTheDocument();
    expect(screen.getByText(/review these tasks and update their priority/i)).toBeInTheDocument();
    expect(intelligenceApi.overview).toHaveBeenCalledWith("org-a");
    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));
    await waitFor(() => expect(intelligenceApi.overview).toHaveBeenCalledTimes(2));
  });

  it("shows assigned workload only when the server indicates the user may see it", async () => {
    renderPage("/intelligence/workforce");
    expect(await screen.findByText("A. Member")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /open tasks/i })).toBeInTheDocument();

    intelligenceApi.overview.mockResolvedValue({ ...overview, workforceAvailable: false, workforce: [] });
    cleanup();
    renderPage("/intelligence/workforce");
    await waitFor(() => expect(screen.getByText(/available to organization administrators and authorized managers/i)).toBeInTheDocument());
  });

  it("shows truthful empty and request-error states", async () => {
    intelligenceApi.overview.mockResolvedValueOnce({ ...overview, findings: [], workforce: [] });
    renderPage("/intelligence/bottlenecks");
    expect(await screen.findByText("No findings for this view.")).toBeInTheDocument();

    cleanup();
    intelligenceApi.overview.mockRejectedValueOnce(new Error("Service unavailable"));
    renderPage("/intelligence/risks");
    expect(await screen.findByRole("alert")).toHaveTextContent("Service unavailable");
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => expect(intelligenceApi.overview).toHaveBeenCalledTimes(3));
  });
});
