import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DigitalTwinPage } from "./DigitalTwinPage.jsx";
import { intelligenceApi } from "./intelligenceApi.js";
import { workflowApi } from "../workflows/workflowsApi.js";

vi.mock("@xyflow/react", () => ({
  Background: () => null,
  Controls: () => null,
  Handle: () => null,
  MiniMap: () => null,
  Position: { Left: "left", Right: "right" },
  ReactFlow: ({ nodes, edges, nodeTypes }) => (
    <div aria-label="Published workflow digital twin">
      {nodes.map((node) => {
        const Node = nodeTypes[node.type];
        return <Node key={node.id} data={node.data} />;
      })}
      <span>{edges.length} connections</span>
    </div>
  ),
}));

vi.mock("recharts", () => ({
  Bar: () => null,
  BarChart: ({ children }) => <div>{children}</div>,
  CartesianGrid: () => null,
  ResponsiveContainer: ({ children }) => <div>{children}</div>,
  Tooltip: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));

vi.mock("../../state/sessionStore.js", () => ({
  useSessionStore: (selector) => selector({
    activeOrganizationId: "org-a",
    organizations: [{ id: "org-a", name: "Example College", type: "college", permissions: ["intelligence:read", "workflows:read"] }],
    user: { displayName: "Admin", email: "admin@example.test" },
    setActiveOrganization: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("../../api/client.js", () => ({
  getApiError: (error) => error?.message || "Unable to load digital twin.",
  apiClient: { get: vi.fn() },
}));

vi.mock("../workflows/workflowsApi.js", () => ({ workflowApi: { list: vi.fn() } }));
vi.mock("./intelligenceApi.js", () => ({
  intelligenceApi: {
    digitalTwin: vi.fn(),
    listSimulations: vi.fn(),
    simulate: vi.fn(),
  },
}));

const workflows = {
  items: [{
    _id: "workflow-a",
    name: "Purchase review",
    status: "published",
    currentPublishedVersion: 4,
    currentPublishedVersionId: "version-a",
  }],
};
const twin = {
  generatedAt: "2026-06-15T12:00:00.000Z",
  observationWindow: { from: "2026-03-17T12:00:00.000Z", to: "2026-06-15T12:00:00.000Z", days: 90 },
  sample: { executions: 2, capped: false },
  workflow: { id: "workflow-a", name: "Purchase review", departmentId: "dept-a", publishedVersion: 4, status: "published" },
  graph: {
    nodes: [{ id: "start", type: "start", position: { x: 0, y: 0 }, data: { label: "Start" } }],
    edges: [],
  },
  metrics: {
    observedExecutionCount: 2,
    completedExecutionCount: 1,
    measuredExecutionCount: 1,
    averageCycleTimeMs: 3600000,
    averageMeasuredNodeTimeMs: 3600000,
    averageTaskTimeMs: 1800000,
    averageApprovalWaitMs: 1800000,
    failureRatePercent: 50,
    historyWindowDays: 90,
  },
  nodes: [{ nodeId: "start", type: "start", label: "Start", executions: 1, failures: 0, averageDurationMs: 1800000, sampleCount: 1 }],
  statusCounts: { completed: 1, failed: 1 },
};

function renderPage(mode = "twin") {
  return render(<MemoryRouter><DigitalTwinPage mode={mode} /></MemoryRouter>);
}

describe("workflow digital twin and what-if simulator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    workflowApi.list.mockResolvedValue(workflows);
    intelligenceApi.digitalTwin.mockResolvedValue(twin);
    intelligenceApi.listSimulations.mockResolvedValue({ items: [], pagination: { total: 0 } });
  });

  it("renders a published graph with observed execution timing", async () => {
    renderPage();
    expect(await screen.findByText("Purchase review")).toBeInTheDocument();
    expect(screen.getByText("Average cycle")).toBeInTheDocument();
    expect(screen.getByText("1h")).toBeInTheDocument();
    expect(screen.getByText(/1 observed · 0 failed/i)).toBeInTheDocument();
    expect(intelligenceApi.digitalTwin).toHaveBeenCalledWith("org-a", "workflow-a");
  });

  it("persists a hypothetical scenario using the bounded assumptions", async () => {
    intelligenceApi.simulate.mockResolvedValue({
      _id: "simulation-a",
      name: "Reduce approval waiting",
      projection: { estimatedCycleTimeMs: 2340000, estimatedTimeSavedPerRunMs: 1260000, estimatedWeeklyHoursSaved: 3.5 },
      workflowId: { name: "Purchase review" },
      workflowVersionId: { version: 4 },
      createdAt: "2026-06-15T12:00:00.000Z",
    });
    renderPage("simulator");

    await screen.findByText("Measured baseline");
    fireEvent.change(screen.getByLabelText(/scenario name/i), { target: { value: "Reduce approval waiting" } });
    fireEvent.change(screen.getByLabelText(/approval-stage time reduced/i), { target: { value: "0.25" } });
    fireEvent.click(screen.getByRole("button", { name: /save hypothetical simulation/i }));

    await screen.findByText(/hypothetical scenario saved/i);
    expect(intelligenceApi.simulate).toHaveBeenCalledWith("org-a", {
      workflowId: "workflow-a",
      name: "Reduce approval waiting",
      taskTimeReductionPercent: 10,
      approvalWaitReductionHours: 0.25,
      expectedWeeklyRuns: 10,
    });
    expect(screen.getByText(/estimated saved: 21 min per run/i)).toBeInTheDocument();
  });

  it("shows truthful empty and failed-load states", async () => {
    workflowApi.list.mockResolvedValueOnce({ items: [] });
    renderPage();
    expect(await screen.findByText(/publish a workflow to build its digital twin/i)).toBeInTheDocument();

    workflowApi.list.mockResolvedValue(workflows);
    intelligenceApi.digitalTwin.mockRejectedValueOnce(new Error("Workflow unavailable"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Workflow unavailable");
  });
});
