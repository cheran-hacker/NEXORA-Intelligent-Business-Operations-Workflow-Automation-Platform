import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { intelligenceApi, authApi } = vi.hoisted(() => ({
  intelligenceApi: { report: vi.fn(), askAssistant: vi.fn() },
  authApi: { profile: vi.fn(), updateProfile: vi.fn() },
}));

vi.mock("../intelligence/intelligenceApi.js", () => ({ intelligenceApi }));
vi.mock("../auth/authApi.js", () => ({ authApi }));

import { csvCell, ReportsPage } from "./ReportsPage.jsx";
import { AssistantPage } from "../assistant/AssistantPage.jsx";
import { SettingsPage } from "../settings/SettingsPage.jsx";
import { useSessionStore } from "../../state/sessionStore.js";

const profile = {
  id: "user-1",
  email: "member@example.test",
  displayName: "Member",
  preferences: { theme: "dark" },
};

describe("reports, assistant, and profile settings", () => {
  beforeEach(() => {
    useSessionStore.setState({
      user: profile,
      organizations: [{
        id: "org-1",
        name: "Example College",
        type: "college",
        permissions: ["intelligence:read"],
      }],
      activeOrganizationId: "org-1",
      status: "authenticated",
      error: null,
    });
    intelligenceApi.report.mockReset().mockResolvedValue({
      generatedAt: "2026-06-10T12:00:00.000Z",
      basis: "current_snapshot",
      summary: { openTasks: 3, overdueTasks: 1, pendingApprovals: 2, failedWorkflowRuns: 0, failedAutomationRuns: 0 },
      departments: [{ id: "dept-1", name: "Operations", openTasks: 3, overdueTasks: 1, staleTasks: 0, unassignedTasks: 0, pendingApprovals: 2, failedWorkflowRuns: 0, failedAutomationRuns: 0 }],
      findings: [{ id: "overdue-tasks", title: "Open tasks are past due", count: 1, description: "Actual overdue records.", recommendation: "Review the task.", evidence: [] }],
    });
    intelligenceApi.askAssistant.mockReset().mockResolvedValue({
      answer: "There is 1 open task past due in your authorized scope.",
      evidence: [{ findingId: "overdue-tasks", title: "Open tasks are past due", count: 1, href: "/tasks", records: [{ id: "task-1", resourceType: "task", title: "Budget review" }] }],
      generatedAt: "2026-06-10T12:00:00.000Z",
      source: "operational_records",
    });
    authApi.profile.mockReset().mockResolvedValue(profile);
    authApi.updateProfile.mockReset().mockImplementation(async (changes) => ({
      ...profile,
      displayName: changes.displayName,
      preferences: { theme: changes.theme },
    }));
  });

  it("neutralizes spreadsheet formulas after leading whitespace and control characters", () => {
    expect(csvCell("=1+1")).toBe("\"'=1+1\"");
    expect(csvCell(" \t=HYPERLINK(\"https://example.test\")")).toBe("\"' \t=HYPERLINK(\"\"https://example.test\"\")\"");
    expect(csvCell("ordinary department")).toBe("\"ordinary department\"");
  });

  it("renders a live operational snapshot with scoped department details", async () => {
    render(<MemoryRouter><ReportsPage /></MemoryRouter>);
    expect(await screen.findAllByText("3")).toHaveLength(2);
    expect(screen.getByText("Operations")).toBeInTheDocument();
    expect(screen.getByText("Open tasks are past due")).toBeInTheDocument();
    expect(intelligenceApi.report).toHaveBeenCalledWith("org-1");
  });

  it("shows a truthful empty report when the organization has no current findings", async () => {
    intelligenceApi.report.mockResolvedValueOnce({
      generatedAt: "2026-06-10T12:00:00.000Z",
      basis: "current_snapshot",
      summary: { openTasks: 0, overdueTasks: 0, pendingApprovals: 0, failedWorkflowRuns: 0, failedAutomationRuns: 0 },
      departments: [],
      findings: [],
    });
    render(<MemoryRouter><ReportsPage /></MemoryRouter>);
    expect(await screen.findByText("No current findings")).toBeInTheDocument();
    expect(screen.getByText("No departments are available in your current scope.")).toBeInTheDocument();
  });

  it("sends a question to the evidence-grounded assistant and displays supporting records", async () => {
    render(<MemoryRouter><AssistantPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "How many tasks are overdue?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByText(/1 open task past due/)).toBeInTheDocument();
    expect(screen.getByText("Budget review")).toBeInTheDocument();
    expect(intelligenceApi.askAssistant).toHaveBeenCalledWith("org-1", "How many tasks are overdue?");
  });

  it("surfaces assistant request failures without inventing an answer", async () => {
    intelligenceApi.askAssistant.mockRejectedValueOnce(new Error("Service unavailable."));
    render(<MemoryRouter><AssistantPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "How many tasks are overdue?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Service unavailable.");
  });

  it("saves personal display name and theme without changing the account email", async () => {
    render(<MemoryRouter><SettingsPage /></MemoryRouter>);
    expect(await screen.findByDisplayValue("member@example.test")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "New Member Name" } });
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() => expect(authApi.updateProfile).toHaveBeenCalledWith({
      displayName: "New Member Name",
      theme: "light",
    }));
    expect(await screen.findByRole("status")).toHaveTextContent("Profile settings saved.");
    expect(useSessionStore.getState().user.preferences.theme).toBe("light");
  });
});
