import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspacePage } from "./WorkspacePage.jsx";
import { useSessionStore } from "../../state/sessionStore.js";
import { organizationApi } from "../organizations/organizationApi.js";
import { projectApi, taskApi } from "../operations/operationsApi.js";
import { workflowApi } from "../workflows/workflowsApi.js";
import { approvalsApi } from "../approvals/approvalsApi.js";
import { intelligenceApi } from "../intelligence/intelligenceApi.js";

vi.mock("../organizations/organizationApi.js", () => ({
  organizationApi: { getCurrent: vi.fn() },
}));
vi.mock("../operations/operationsApi.js", () => ({
  projectApi: { list: vi.fn() },
  taskApi: { list: vi.fn() },
}));
vi.mock("../workflows/workflowsApi.js", () => ({
  workflowApi: { list: vi.fn() },
}));
vi.mock("../approvals/approvalsApi.js", () => ({
  approvalsApi: { list: vi.fn() },
}));
vi.mock("../intelligence/intelligenceApi.js", () => ({
  intelligenceApi: { overview: vi.fn() },
}));

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

describe("workspace shell", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    projectApi.list.mockResolvedValue({ projects: [], pagination: { total: 0 } });
    taskApi.list.mockResolvedValue({ tasks: [], pagination: { total: 0 } });
    workflowApi.list.mockResolvedValue({ workflows: [], pagination: { total: 0 } });
    approvalsApi.list.mockResolvedValue({ requests: [], pagination: { total: 0 } });
    intelligenceApi.overview.mockResolvedValue({ findings: [] });
    useSessionStore.setState({
      user: null,
      organizations: [],
      activeOrganizationId: null,
      status: "unauthenticated",
    });
  });

  it("shows a real no-organization state without fabricated metrics", () => {
    render(<MemoryRouter><WorkspacePage /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: /this account has no organization workspace/i })).toBeInTheDocument();
    expect(screen.getByText(/ask its administrator to invite you/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /create an organization/i })).toHaveAttribute("href", "/register");
  });

  it("supports collapsible sidebar and quick-jump module navigation", async () => {
    useSessionStore.setState({
      user: { id: "u1", displayName: "Admin User", email: "admin@nexora.test" },
      activeOrganizationId: "org-1",
      organizations: [{
        id: "org-1",
        name: "Example Corp",
        type: "company",
        permissions: ["organization:read", "projects:read", "tasks:read", "intelligence:read"],
      }],
      status: "authenticated",
    });
    organizationApi.getCurrent.mockResolvedValue({
      id: "org-1",
      name: "Example Corp",
      type: "company",
      onboardingState: "complete",
      settings: { timeZone: "UTC", locale: "en" },
    });

    render(<MemoryRouter><WorkspacePage /></MemoryRouter>);
    expect(await screen.findByText(/your operational workspace is ready/i)).toBeInTheDocument();

    const collapseBtn = screen.getByRole("button", { name: /collapse sidebar/i });
    fireEvent.click(collapseBtn);
    expect(screen.getByRole("button", { name: /expand sidebar/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /quick jump to module/i }));
    const input = screen.getByPlaceholderText(/jump to an authorized module/i);
    fireEvent.change(input, { target: { value: "Process mining" } });
    expect(screen.getByRole("button", { name: "Process mining" })).toBeInTheDocument();
  });

  it("displays real API KPI counts and supports topbar theme switching", async () => {
    useSessionStore.setState({
      user: { id: "u1", displayName: "Cheran S", email: "cheran@nexora.test" },
      activeOrganizationId: "org-1",
      organizations: [{
        id: "org-1",
        name: "Example Corp",
        type: "company",
        role: "Organization Admin",
        permissions: ["organization:read", "projects:read", "tasks:read", "workflows:read", "approvals:read", "intelligence:read"],
      }],
      status: "authenticated",
    });
    organizationApi.getCurrent.mockResolvedValue({
      id: "org-1",
      name: "Example Corp",
      type: "company",
      onboardingState: "complete",
      settings: { timeZone: "UTC", locale: "en" },
    });
    projectApi.list.mockResolvedValue({ projects: [], pagination: { total: 7 } });
    taskApi.list.mockResolvedValue({ tasks: [{ _id: "t1", status: "in_progress" }], pagination: { total: 14 } });
    workflowApi.list.mockResolvedValue({ workflows: [], pagination: { total: 3 } });
    approvalsApi.list.mockResolvedValue({ requests: [], pagination: { total: 2 } });

    render(<MemoryRouter><WorkspacePage /></MemoryRouter>);
    expect(await screen.findByText("7")).toBeInTheDocument();
    expect(screen.getByText("14")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();

    const darkBtn = screen.getByRole("button", { name: "Dark theme" });
    fireEvent.click(darkBtn);
    expect(darkBtn).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.bsTheme).toBe("dark");
    expect(window.localStorage.getItem("nexora-theme")).toBe("dark");

    const lightBtn = screen.getByRole("button", { name: "Light theme" });
    fireEvent.click(lightBtn);
    expect(lightBtn).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.dataset.bsTheme).toBe("light");

    const purpleBtn = screen.getByRole("button", { name: "Purple theme" });
    fireEvent.click(purpleBtn);
    expect(purpleBtn).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.dataset.theme).toBe("purple");
    expect(document.documentElement.dataset.bsTheme).toBe("dark");
  });
});

