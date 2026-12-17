import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProcessMiningPage } from "./ProcessMiningPage.jsx";
import { useSessionStore } from "../../state/sessionStore.js";
import { intelligenceApi } from "./intelligenceApi.js";
import { workflowApi } from "../workflows/workflowsApi.js";
import { departmentApi } from "../operations/operationsApi.js";

vi.mock("@xyflow/react", () => ({
  Background: () => null,
  Controls: () => null,
  Handle: () => null,
  MarkerType: { ArrowClosed: "arrowclosed" },
  MiniMap: () => null,
  Position: { Left: "left", Right: "right" },
  ReactFlow: ({ nodes, edges, nodeTypes }) => (
    <div aria-label="Discovered process flow map">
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

vi.mock("./intelligenceApi.js", () => ({
  intelligenceApi: {
    processMiningOverview: vi.fn(),
    processMiningDiscovery: vi.fn(),
    processMiningVariants: vi.fn(),
    processMiningBottlenecks: vi.fn(),
    processMiningConformance: vi.fn(),
    processMiningExecutions: vi.fn(),
    processMiningRecommendations: vi.fn(),
  },
}));

vi.mock("../workflows/workflowsApi.js", () => ({
  workflowApi: { list: vi.fn() },
}));

vi.mock("../operations/operationsApi.js", () => ({
  departmentApi: { list: vi.fn() },
}));

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/process-mining"]}>
      <ProcessMiningPage />
    </MemoryRouter>,
  );
}

describe("process mining dashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSessionStore.setState({
      user: { id: "u1", displayName: "Admin", email: "admin@nexora.test" },
      activeOrganizationId: "org-1",
      organizations: [{ id: "org-1", name: "Example Org", type: "company", permissions: ["intelligence:read", "workflows:read"] }],
      status: "authenticated",
    });
    workflowApi.list.mockResolvedValue({ items: [{ _id: "wf-1", name: "Procurement Flow" }] });
    departmentApi.list.mockResolvedValue({ items: [{ _id: "dept-1", name: "Finance" }] });
  });

  it("renders overview, discovery, variants, bottlenecks, conformance, recommendations, and execution timeline", async () => {
    intelligenceApi.processMiningOverview.mockResolvedValue({
      sample: {
        analyzedExecutions: 4,
        completedExecutions: 3,
        failedExecutions: 1,
        completionRatePercent: 75,
        averageDurationMs: 120000,
        medianDurationMs: 90000,
        bottleneckCount: 1,
        conformanceRatePercent: 75,
        sampleCapped: false,
      },
      slowestActivities: [{ label: "Finance Approval", averageDurationMs: 90000 }],
    });
    intelligenceApi.processMiningDiscovery.mockResolvedValue({
      nodes: [{ nodeId: "n1", label: "Finance Approval", nodeType: "approval", executionCount: 4, failureCount: 1, averageDurationMs: 90000 }],
      transitions: [],
    });
    intelligenceApi.processMiningVariants.mockResolvedValue({
      variants: [{
        variantId: "v1",
        workflowName: "Procurement Flow",
        version: 1,
        path: [{ nodeId: "n1", label: "Finance Approval" }],
        count: 3,
        sharePercent: 75,
        completionRatePercent: 100,
        averageDurationMs: 90000,
        isConformant: true,
        hasRepeatedSteps: false,
      }],
    });
    intelligenceApi.processMiningBottlenecks.mockResolvedValue({
      minimumSamplesRequired: 2,
      bottlenecks: [{
        nodeId: "n1",
        activity: "Finance Approval",
        nodeType: "approval",
        affectedExecutions: 4,
        sampleCount: 3,
        medianDurationMs: 90000,
        explanation: "Median duration is 2x baseline.",
      }],
    });
    intelligenceApi.processMiningConformance.mockResolvedValue({
      conformantCount: 3,
      deviatingCount: 1,
      conformanceRatePercent: 75,
      deviations: [{
        executionId: "exec-123456",
        workflowName: "Procurement Flow",
        version: 1,
        workflowFailed: true,
        repeatedActivities: [],
        unexpectedActivities: [],
        expectedNotExecuted: [],
      }],
    });
    intelligenceApi.processMiningExecutions.mockResolvedValue({
      items: [{
        executionId: "exec-123456",
        workflowName: "Procurement Flow",
        version: 1,
        executionStatus: "completed",
        durationMs: 120000,
        eventCount: 1,
        events: [{ eventType: "Workflow Started", activityName: "Procurement Flow", derived: false, sourceRef: { model: "WorkflowExecution" }, timestamp: "2026-06-15T12:00:00.000Z" }],
      }],
      pagination: { page: 1, pages: 1, total: 1 },
    });
    intelligenceApi.processMiningRecommendations.mockResolvedValue({
      recommendations: [{
        id: "rec-1",
        confidence: "high",
        affectedExecutions: 4,
        title: "High waiting time at approval",
        finding: "Approval wait is elevated.",
        detectionLogic: "Median >= 1.5x baseline.",
        suggestedImprovement: "Add backup approvers.",
        limitations: "Timestamp-only scope.",
      }],
    });

    renderPage();
    expect(await screen.findByText("Observed Process Discovery & Conformance")).toBeInTheDocument();
    expect(screen.getByText("75%")).toBeInTheDocument();
    expect(screen.getByText("High waiting time at approval")).toBeInTheDocument();
    expect(screen.getByText("Workflow Started")).toBeInTheDocument();
  });

  it("shows honest empty state and API error state", async () => {
    intelligenceApi.processMiningOverview.mockResolvedValue({
      sample: {
        analyzedExecutions: 0,
        completedExecutions: 0,
        failedExecutions: 0,
        completionRatePercent: 0,
        averageDurationMs: 0,
        medianDurationMs: 0,
        bottleneckCount: 0,
        conformanceRatePercent: 0,
        sampleCapped: false,
      },
      slowestActivities: [],
    });
    intelligenceApi.processMiningDiscovery.mockResolvedValue({ nodes: [], transitions: [] });
    intelligenceApi.processMiningVariants.mockResolvedValue({ variants: [] });
    intelligenceApi.processMiningBottlenecks.mockResolvedValue({ bottlenecks: [] });
    intelligenceApi.processMiningConformance.mockResolvedValue({ conformantCount: 0, deviatingCount: 0, conformanceRatePercent: 0, deviations: [] });
    intelligenceApi.processMiningExecutions.mockResolvedValue({ items: [], pagination: { page: 1, pages: 1, total: 0 } });
    intelligenceApi.processMiningRecommendations.mockResolvedValue({ recommendations: [] });

    renderPage();
    expect(await screen.findByText("No workflow executions recorded")).toBeInTheDocument();
  });

  it("shows API error alert when process mining request fails", async () => {
    intelligenceApi.processMiningOverview.mockRejectedValueOnce(new Error("Process mining unavailable"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Process mining unavailable");
  });
});
