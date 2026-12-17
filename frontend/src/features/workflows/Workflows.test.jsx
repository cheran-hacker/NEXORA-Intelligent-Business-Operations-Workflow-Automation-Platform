import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkflowsPage } from "./WorkflowsPage.jsx";
import { WorkflowEditorPage } from "./WorkflowEditorPage.jsx";
import { WorkflowExecutionsPage } from "./WorkflowExecutionsPage.jsx";
import { workflowApi } from "./workflowsApi.js";
import { departmentApi, peopleApi, projectApi, roleApi } from "../operations/operationsApi.js";

vi.mock("@xyflow/react", async () => {
  const { createElement, useState } = await import("react");
  return {
    addEdge: (edge, edges) => [...edges, edge],
    Background: () => null,
    Controls: () => null,
    Handle: () => null,
    MiniMap: () => null,
    Position: { Left: "left", Right: "right" },
    ReactFlow: ({ nodes, onNodeClick }) => createElement("div", { "aria-label": "Workflow graph editor" },
      nodes.map((node) => createElement("button", {
        type: "button",
        key: node.id,
        onClick: () => onNodeClick?.({}, node),
      }, node.data.label))),
    ReactFlowProvider: ({ children }) => children,
    useEdgesState: (initial) => {
      const [edges, setEdges] = useState(initial);
      return [edges, setEdges, () => {}];
    },
    useNodesState: (initial) => {
      const [nodes, setNodes] = useState(initial);
      return [nodes, setNodes, () => {}];
    },
    useReactFlow: () => ({
      fitView: vi.fn(),
      screenToFlowPosition: ({ x, y }) => ({ x, y }),
    }),
  };
});

vi.mock("../../state/sessionStore.js", () => ({
  useSessionStore: (selector) => selector({
    activeOrganizationId: "org-a",
    organizations: [{
      id: "org-a",
      name: "Example College",
      type: "college",
      permissions: ["workflows:read", "workflows:manage", "workflows:execute", "projects:read", "members:read", "departments:read"],
    }],
    user: { displayName: "Admin", email: "admin@example.test" },
    setActiveOrganization: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("./workflowsApi.js", () => ({
  workflowApi: {
    list: vi.fn(),
    create: vi.fn(),
    get: vi.fn(),
    saveDraft: vi.fn(),
    validate: vi.fn(),
    publish: vi.fn(),
    versions: vi.fn(),
    archive: vi.fn(),
    execute: vi.fn(),
    executions: vi.fn(),
    getExecution: vi.fn(),
    retryExecution: vi.fn(),
  },
  createIdempotencyKey: () => "frontend-run-0001",
  getWorkflowValidationErrors: (error) => error?.response?.data?.error?.details?.errors || [],
}));

vi.mock("../operations/operationsApi.js", () => ({
  departmentApi: { list: vi.fn() },
  peopleApi: { list: vi.fn() },
  projectApi: { list: vi.fn() },
  roleApi: { list: vi.fn() },
}));

const startNode = { id: "start", type: "start", position: { x: 0, y: 0 }, data: { label: "Start", config: {} } };
const endNode = { id: "end", type: "end", position: { x: 250, y: 0 }, data: { label: "End", config: {} } };
const startEdge = { id: "start-end", source: "start", sourceHandle: "out", target: "end", targetHandle: "in", type: "smoothstep" };
const workflow = {
  _id: "workflow-a",
  name: "Faculty Review",
  description: "Route faculty requests",
  departmentId: { _id: "department-a", name: "Faculty" },
  status: "draft",
  versionCounter: 1,
  currentPublishedVersion: null,
  currentPublishedVersionId: null,
};
const details = {
  workflow,
  draft: { _id: "version-a", version: 1, status: "draft", nodes: [startNode, endNode], edges: [startEdge], validationErrors: [] },
  publishedVersion: null,
};
const pageResult = (items = []) => ({ items, pagination: { page: 1, limit: 20, total: items.length, pages: items.length ? 1 : 0 } });

describe("workflow pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    workflowApi.list.mockResolvedValue(pageResult());
    workflowApi.get.mockResolvedValue(details);
    workflowApi.saveDraft.mockResolvedValue(details);
    workflowApi.validate.mockResolvedValue({ valid: true, errors: [] });
    workflowApi.publish.mockResolvedValue({
      version: { version: 1 },
      workflow: {
        ...details,
        publishedVersion: { nodes: [startNode, endNode], edges: [startEdge] },
      },
    });
    workflowApi.versions.mockResolvedValue(pageResult([{ _id: "version-a", version: 1, status: "draft", nodes: [startNode, endNode], edges: [startEdge] }]));
    workflowApi.executions.mockResolvedValue(pageResult());
    departmentApi.list.mockResolvedValue(pageResult([{ _id: "department-a", name: "Faculty" }]));
    projectApi.list.mockResolvedValue(pageResult());
    peopleApi.list.mockResolvedValue(pageResult());
    roleApi.list.mockResolvedValue([]);
    workflowApi.create.mockResolvedValue(details);
  });

  afterEach(() => vi.restoreAllMocks());

  it("renders a real empty workflow state and supports a search filter", async () => {
    render(<MemoryRouter><WorkflowsPage /></MemoryRouter>);
    expect(await screen.findByText("No workflows in your scope yet.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search workflows"), { target: { value: "review" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(workflowApi.list).toHaveBeenLastCalledWith("org-a", expect.objectContaining({ search: "review" })));
  });

  it("shows workflow creator information returned by the API", async () => {
    workflowApi.list.mockResolvedValue(pageResult([{
      ...workflow,
      createdByMembershipId: { userId: { displayName: "Department Manager" } },
    }]));
    render(<MemoryRouter><WorkflowsPage /></MemoryRouter>);
    expect(await screen.findByText("Created by Department Manager")).toBeInTheDocument();
  });

  it("shows a retryable list error when the workflow API is unavailable", async () => {
    workflowApi.list.mockRejectedValue(new Error("Service unavailable."));
    render(<MemoryRouter><WorkflowsPage /></MemoryRouter>);
    expect(await screen.findByRole("alert")).toHaveTextContent("Service unavailable.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(workflowApi.list).toHaveBeenCalledTimes(2));
  });

  it("creates a workflow from the organization department form", async () => {
    render(<MemoryRouter><WorkflowsPage /></MemoryRouter>);
    await screen.findByLabelText("Workflow name");
    fireEvent.change(screen.getByLabelText("Workflow name"), { target: { value: "Faculty Review" } });
    fireEvent.change(screen.getByLabelText("Department"), { target: { value: "department-a" } });
    fireEvent.change(screen.getByLabelText("Workflow description"), { target: { value: "Route requests" } });
    fireEvent.click(screen.getByRole("button", { name: "Create workflow" }));
    await waitFor(() => expect(workflowApi.create).toHaveBeenCalledWith("org-a", {
      name: "Faculty Review",
      description: "Route requests",
      departmentId: "department-a",
    }));
  });

  it("configures a canvas node and saves only serializable draft graph data", async () => {
    render(<MemoryRouter initialEntries={["/workflows/workflow-a/edit"]}>
      <Routes><Route path="/workflows/:workflowId/edit" element={<WorkflowEditorPage />} /></Routes>
    </MemoryRouter>);
    await screen.findByLabelText("Workflow name");
    fireEvent.click(screen.getByRole("button", { name: /Task Create a task/i }));
    fireEvent.change(screen.getByLabelText("Task title"), { target: { value: "Review request" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(workflowApi.saveDraft).toHaveBeenCalled());
    const saved = workflowApi.saveDraft.mock.calls[0][2];
    expect(saved.nodes).toHaveLength(3);
    expect(saved.nodes[2].data.config.title).toBe("Review request");
    expect(saved.nodes[2]).not.toHaveProperty("selected");
    expect(await screen.findByText("Draft v1 saved.")).toBeInTheDocument();
  });

  it("shows server validation errors instead of publishing an invalid graph", async () => {
    workflowApi.validate.mockResolvedValue({
      valid: false,
      errors: [{ code: "MISSING_END_NODE", message: "Add an End node.", nodeId: null, field: "nodes" }],
    });
    render(<MemoryRouter initialEntries={["/workflows/workflow-a/edit"]}>
      <Routes><Route path="/workflows/:workflowId/edit" element={<WorkflowEditorPage />} /></Routes>
    </MemoryRouter>);
    await screen.findByLabelText("Workflow name");
    fireEvent.click(screen.getByRole("button", { name: "Validate" }));
    expect(await screen.findByText("Add an End node.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Resolve the listed validation errors");
  });

  it("validates and publishes the saved workflow draft after confirmation", async () => {
    const confirmation = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<MemoryRouter initialEntries={["/workflows/workflow-a/edit"]}>
      <Routes><Route path="/workflows/:workflowId/edit" element={<WorkflowEditorPage />} /></Routes>
    </MemoryRouter>);
    await screen.findByLabelText("Workflow name");
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(workflowApi.validate).toHaveBeenCalledWith("org-a", "workflow-a"));
    await waitFor(() => expect(workflowApi.publish).toHaveBeenCalledWith("org-a", "workflow-a"));
    expect(await screen.findByText("Version 1 was published.")).toBeInTheDocument();
    expect(confirmation).toHaveBeenCalled();
    confirmation.mockRestore();
  });

  it("renders persisted execution status and node outcomes", async () => {
    workflowApi.get.mockResolvedValue({ ...details, workflow: { ...workflow, status: "published", currentPublishedVersion: 1 } });
    workflowApi.executions.mockResolvedValue(pageResult([{
      _id: "execution-a",
      executionStatus: "failed",
      currentNodeId: "task-1",
      workflowVersionId: { version: 1 },
      startedAt: "2026-01-01T10:00:00Z",
      completedAt: "2026-01-01T10:02:00Z",
      triggeredByMembershipId: { userId: { displayName: "Manager" } },
      errorDetails: { code: "TASK_FAILED", message: "Task could not be created." },
      nodeExecutionHistory: [{ nodeId: "task-1", nodeType: "task", status: "failed", error: { message: "Task could not be created." } }],
    }]));
    workflowApi.getExecution.mockResolvedValue({
      _id: "execution-a",
      executionStatus: "failed",
      workflowVersionId: { version: 1 },
      triggeredByMembershipId: { userId: { displayName: "Manager" } },
      errorDetails: { code: "TASK_FAILED", message: "Task could not be created.", retryable: false },
      nodeExecutionHistory: [{ nodeId: "task-1", nodeType: "task", status: "failed", error: { message: "Task could not be created." } }],
    });
    render(<MemoryRouter initialEntries={["/workflows/workflow-a/executions/execution-a"]}>
      <Routes><Route path="/workflows/:workflowId/executions/:executionId" element={<WorkflowExecutionsPage />} /></Routes>
    </MemoryRouter>);
    expect(await screen.findAllByText("Task could not be created.")).toHaveLength(2);
    expect(screen.getAllByText("failed").length).toBeGreaterThan(1);
    expect(screen.getByText(/Version 1/)).toBeInTheDocument();
  });
});
