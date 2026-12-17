import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DependencyGraphPage } from "./DependencyGraphPage.jsx";
import { useSessionStore } from "../../state/sessionStore.js";
import { departmentApi } from "../operations/operationsApi.js";
import { intelligenceApi } from "./intelligenceApi.js";

vi.mock("@xyflow/react", () => ({
  Background: () => null,
  Controls: () => null,
  Handle: () => null,
  MarkerType: { ArrowClosed: "arrowclosed" },
  MiniMap: () => null,
  Position: { Left: "left", Right: "right" },
  ReactFlow: ({ nodes, edges, nodeTypes, onNodeClick }) => (
    <div aria-label="Organizational dependency graph">
      {nodes.map((node) => {
        const Node = nodeTypes[node.type];
        return (
          <button key={node.id} type="button" onClick={() => onNodeClick?.(null, node)}>
            <Node data={node.data} />
          </button>
        );
      })}
      <span>{edges.length} links</span>
    </div>
  ),
}));

vi.mock("./intelligenceApi.js", () => ({
  intelligenceApi: {
    dependencyGraph: vi.fn(),
    dependencyImpact: vi.fn(),
  },
}));

vi.mock("../operations/operationsApi.js", () => ({
  departmentApi: { list: vi.fn() },
}));

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/dependency-graph"]}>
      <DependencyGraphPage />
    </MemoryRouter>,
  );
}

describe("organizational dependency graph UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSessionStore.setState({
      user: { id: "u1", displayName: "Admin", email: "admin@nexora.test" },
      activeOrganizationId: "org-1",
      organizations: [{ id: "org-1", name: "Example Org", type: "company", permissions: ["intelligence:read"] }],
      status: "authenticated",
    });
    departmentApi.list.mockResolvedValue({ items: [{ _id: "dept-1", name: "Engineering" }] });
  });

  it("renders dependency graph nodes and loads impact analysis on selection", async () => {
    intelligenceApi.dependencyGraph.mockResolvedValue({
      summary: {
        nodeCount: 2,
        edgeCount: 1,
        blockedTaskCount: 1,
        circularDependencyCount: 0,
        crossDepartmentCount: 0,
        explicitTaskDependencyCount: 1,
      },
      nodes: [
        { id: "task:t1", entityId: "t1", entityType: "task", label: "Schema Task", status: "in_progress", meta: { isBlocked: false } },
        { id: "task:t2", entityId: "t2", entityType: "task", label: "API Task", status: "todo", meta: { isBlocked: true } },
      ],
      edges: [
        { id: "e1", source: "task:t1", target: "task:t2", type: "DEPENDS_ON", label: "DEPENDS_ON" },
      ],
      criticalPath: { available: false },
    });
    intelligenceApi.dependencyImpact.mockResolvedValue({
      node: { id: "task:t1", entityType: "task", label: "Schema Task", status: "in_progress" },
      upstream: [],
      downstream: [{ id: "task:t2", entityType: "task", label: "API Task", status: "todo" }],
      impact: {
        explanation: "Schema Task has 1 downstream connected entity across 1 department.",
      },
    });

    renderPage();
    expect(await screen.findByText("Schema Task")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Schema Task"));
    expect(await screen.findByText("Schema Task has 1 downstream connected entity across 1 department.")).toBeInTheDocument();
  });

  it("shows honest empty state when no graph nodes exist", async () => {
    intelligenceApi.dependencyGraph.mockResolvedValue({
      summary: {
        nodeCount: 0,
        edgeCount: 0,
        blockedTaskCount: 0,
        circularDependencyCount: 0,
        crossDepartmentCount: 0,
        explicitTaskDependencyCount: 0,
      },
      nodes: [],
      edges: [],
      criticalPath: { available: false },
    });

    renderPage();
    expect(await screen.findByText("No dependency graph records")).toBeInTheDocument();
  });

  it("shows API error alert when dependency graph request fails", async () => {
    intelligenceApi.dependencyGraph.mockRejectedValueOnce(new Error("Graph service unavailable"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Graph service unavailable");
  });
});
