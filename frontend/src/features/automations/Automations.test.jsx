import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AutomationsPage } from "./AutomationsPage.jsx";
import { automationApi } from "./automationsApi.js";
import { departmentApi } from "../operations/operationsApi.js";

vi.mock("../../state/sessionStore.js", () => ({
  useSessionStore: (selector) => selector({
    activeOrganizationId: "org-a",
    organizations: [{ id: "org-a", permissions: ["automations:manage"] }],
  }),
}));

vi.mock("./automationsApi.js", () => ({
  automationApi: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    setEnabled: vi.fn(),
    logs: vi.fn(),
    retry: vi.fn(),
    dispatchOverdue: vi.fn(),
  },
}));

vi.mock("../operations/operationsApi.js", () => ({
  departmentApi: { list: vi.fn() },
}));

const page = (items = []) => ({ items, pagination: { page: 1, limit: 50, total: items.length, pages: 1 } });

describe("automation rules UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    automationApi.list.mockResolvedValue(page());
    automationApi.logs.mockResolvedValue(page());
    automationApi.create.mockResolvedValue({ _id: "rule-a" });
    departmentApi.list.mockResolvedValue(page([{ _id: "department-a", name: "Finance" }]));
  });

  it("shows an empty state and supports creating event-driven rules", async () => {
    render(<MemoryRouter><AutomationsPage /></MemoryRouter>);
    expect(await screen.findByText("No automation rules yet.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Rule name"), { target: { value: "Notify finance" } });
    fireEvent.change(screen.getByLabelText("Department"), { target: { value: "department-a" } });
    fireEvent.change(screen.getByLabelText("Action 1"), { target: { value: "create_task" } });
    fireEvent.change(screen.getByLabelText("Action configuration (JSON)"), {
      target: { value: '{"projectId":"111111111111111111111111","title":"Follow up"}' },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create disabled rule" }));
    await waitFor(() => expect(automationApi.create).toHaveBeenCalledWith("org-a", expect.objectContaining({
      name: "Notify finance",
      departmentId: "department-a",
      triggerEvent: "task.created",
      conditions: [],
      actions: [{ type: "create_task", config: { projectId: "111111111111111111111111", title: "Follow up" } }],
      enabled: false,
    })));
  });

  it("shows persisted failure information in execution logs", async () => {
    automationApi.list.mockResolvedValue(page([{ _id: "rule-a", name: "Task notifier", enabled: true, triggerEvent: "task.created", actions: [] }]));
    automationApi.logs.mockResolvedValue(page([{
      _id: "log-a",
      triggerEvent: "task.created",
      executionStatus: "failed",
      attempt: 1,
      errorDetails: "The automation action failed.",
      actionHistory: [{ actionIndex: 0, actionType: "notify", status: "failed", error: "The automation action failed." }],
    }]));
    render(<MemoryRouter><AutomationsPage /></MemoryRouter>);
    await screen.findByText("Task notifier");
    fireEvent.click(screen.getByRole("button", { name: "Logs" }));
    expect(await screen.findByText("The automation action failed.")).toBeInTheDocument();
  });
});
