import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectsPage } from "./ProjectsPage.jsx";
import { TasksPage } from "./TasksPage.jsx";
import { TaskDetailsPage } from "./TaskDetailsPage.jsx";
import { departmentApi, peopleApi, projectApi, taskApi } from "./operationsApi.js";

vi.mock("../../state/sessionStore.js", () => ({
  useSessionStore: (selector) => selector({
    activeOrganizationId: "org-a",
    organizations: [{ id: "org-a", name: "Example College", type: "college", permissions: ["organization:manage", "projects:read", "projects:manage", "tasks:read", "tasks:manage"] }],
    user: { displayName: "Admin", email: "admin@example.test" },
    setActiveOrganization: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("./operationsApi.js", () => ({
  departmentApi: { list: vi.fn() },
  peopleApi: { list: vi.fn() },
  projectApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), archive: vi.fn(), get: vi.fn() },
  taskApi: { list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), archive: vi.fn() },
}));

const pageResult = (items = []) => ({ items, pagination: { page: 1, limit: 20, total: items.length, pages: items.length ? 1 : 0 } });

describe("project and task screens", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    projectApi.list.mockResolvedValue(pageResult());
    departmentApi.list.mockResolvedValue(pageResult([{ _id: "department-a", name: "Admissions" }]));
    peopleApi.list.mockResolvedValue(pageResult());
    taskApi.list.mockResolvedValue(pageResult());
    projectApi.create.mockResolvedValue({});
    taskApi.update.mockResolvedValue({});
  });

  it("creates a department-scoped project and reports its saved state", async () => {
    render(<MemoryRouter><ProjectsPage /></MemoryRouter>);
    await screen.findByText("No projects in your scope yet.");
    fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "Admissions Upgrade" } });
    fireEvent.change(screen.getByLabelText("Department"), { target: { value: "department-a" } });
    fireEvent.click(screen.getByRole("button", { name: /create project/i }));

    expect(await screen.findByRole("status")).toHaveTextContent("Project created.");
    expect(projectApi.create).toHaveBeenCalledWith("org-a", expect.objectContaining({ name: "Admissions Upgrade", departmentId: "department-a" }));
  });

  it("loads task work and sends status changes to the task API", async () => {
    taskApi.list.mockResolvedValue(pageResult([{
      _id: "task-a",
      title: "Review applications",
      description: "",
      status: "todo",
      priority: "high",
      dueDate: null,
      projectId: { name: "Admissions" },
      departmentId: { name: "Admissions" },
      assignedToMembershipId: { userId: { displayName: "Faculty Member" } },
    }]));
    render(<MemoryRouter><TasksPage /></MemoryRouter>);
    expect(await screen.findByText("Review applications")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Status for Review applications"), { target: { value: "done" } });

    await waitFor(() => expect(taskApi.update).toHaveBeenCalledWith("org-a", "task-a", { status: "done" }));
    expect(await screen.findByRole("status")).toHaveTextContent("now done.");
  });

  it("renders persisted task history in the task detail view", async () => {
    taskApi.get.mockResolvedValue({
      task: {
        _id: "task-a",
        title: "Review applications",
        description: "Check submitted records",
        status: "in_progress",
        priority: "medium",
        dueDate: null,
        completedAt: null,
        projectId: { name: "Admissions Upgrade" },
        departmentId: { name: "Admissions" },
        assignedToMembershipId: { userId: { displayName: "Faculty Member" } },
      },
      history: {
        items: [{ _id: "history-a", action: "status_changed", createdAt: "2025-01-01T00:00:00Z", actorMembershipId: { userId: { displayName: "Faculty Member" } }, changes: [{ field: "status", from: "todo", to: "in_progress" }] }],
        pagination: { page: 1, limit: 20, total: 1, pages: 1 },
      },
    });
    render(<MemoryRouter initialEntries={["/tasks/task-a"]}><Routes><Route path="/tasks/:taskId" element={<TaskDetailsPage />} /></Routes></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: "Review applications" })).toBeInTheDocument();
    expect(screen.getByText("status changed")).toBeInTheDocument();
    expect(screen.getByText("todo → in progress")).toBeInTheDocument();
    expect(taskApi.get).toHaveBeenCalledWith("org-a", "task-a", { page: 1, limit: 20 });
  });

  it("links a prerequisite task in TaskDetailsPage", async () => {
    taskApi.list.mockResolvedValue({
      items: [
        { _id: "task-a", title: "Review applications" },
        { _id: "task-prereq", title: "Verify transcripts" },
      ],
    });
    taskApi.get.mockResolvedValue({
      task: {
        _id: "task-a",
        title: "Review applications",
        description: "Check submitted records",
        status: "in_progress",
        priority: "medium",
        dueDate: null,
        completedAt: null,
        dependsOnTaskIds: [],
        projectId: { name: "Admissions Upgrade" },
        departmentId: { name: "Admissions" },
        assignedToMembershipId: { userId: { displayName: "Faculty Member" } },
      },
      history: { items: [], pagination: { page: 1, limit: 20, total: 0, pages: 1 } },
    });
    taskApi.update.mockResolvedValue({ _id: "task-a", dependsOnTaskIds: ["task-prereq"] });

    render(<MemoryRouter initialEntries={["/tasks/task-a"]}><Routes><Route path="/tasks/:taskId" element={<TaskDetailsPage />} /></Routes></MemoryRouter>);
    const select = await screen.findByLabelText(/add prerequisite task/i);
    fireEvent.change(select, { target: { value: "task-prereq" } });
    fireEvent.click(screen.getByRole("button", { name: /^link$/i }));

    await waitFor(() => expect(taskApi.update).toHaveBeenCalledWith("org-a", "task-a", { dependsOnTaskIds: ["task-prereq"] }));
  });
});
