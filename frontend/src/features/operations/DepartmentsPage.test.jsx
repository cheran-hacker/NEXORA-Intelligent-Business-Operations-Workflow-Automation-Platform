import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DepartmentsPage } from "./DepartmentsPage.jsx";
import { departmentApi, peopleApi } from "./operationsApi.js";

vi.mock("../../state/sessionStore.js", () => ({
  useSessionStore: (selector) => selector({
    activeOrganizationId: "org-a",
    organizations: [{ id: "org-a", name: "Example College", type: "college", permissions: ["organization:manage", "departments:read", "departments:manage", "departments:create", "departments:delete"] }],
    user: { displayName: "Admin", email: "admin@example.test" },
    setActiveOrganization: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("./operationsApi.js", () => ({
  departmentApi: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  },
  peopleApi: { list: vi.fn() },
}));

describe("department management page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    departmentApi.list.mockResolvedValue({ items: [] });
    departmentApi.create.mockResolvedValue({});
    peopleApi.list.mockResolvedValue({ items: [] });
  });

  it("loads real departments and shows an honest empty state", async () => {
    render(<MemoryRouter><DepartmentsPage /></MemoryRouter>);
    expect(await screen.findByText("No departments are in your scope yet.")).toBeInTheDocument();
    expect(departmentApi.list).toHaveBeenCalledWith("org-a", { page: 1, limit: 20, search: "" });
  });

  it("displays loaded data and reports a successful department creation", async () => {
    departmentApi.list
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce({ items: [{ _id: "department-1", name: "Admissions", code: "ADM", updatedAt: "2025-01-01T00:00:00Z" }] });
    render(<MemoryRouter><DepartmentsPage /></MemoryRouter>);
    await screen.findByText("No departments are in your scope yet.");

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Admissions" } });
    fireEvent.change(screen.getByLabelText("Code"), { target: { value: "ADM" } });
    fireEvent.click(screen.getByRole("button", { name: /create department/i }));

    expect(await screen.findByRole("status")).toHaveTextContent("Department created.");
    await waitFor(() => expect(screen.getAllByText("Admissions").length).toBeGreaterThan(0));
    expect(departmentApi.create).toHaveBeenCalledWith("org-a", expect.objectContaining({ name: "Admissions", code: "ADM" }));
  });

  it("surfaces API errors and offers an explicit retry", async () => {
    departmentApi.list.mockRejectedValueOnce(new Error("Departments unavailable"));
    render(<MemoryRouter><DepartmentsPage /></MemoryRouter>);
    expect(await screen.findByText("Departments unavailable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });
});
