import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalsPage } from "./ApprovalsPage.jsx";
import { approvalsApi } from "./approvalsApi.js";
import { departmentApi, peopleApi, roleApi } from "../operations/operationsApi.js";

vi.mock("../../state/sessionStore.js", () => ({
  useSessionStore: (selector) => selector({
    activeOrganizationId: "org-a",
    organizations: [{
      id: "org-a",
      membershipId: "member-a",
      permissions: ["approvals:read", "approvals:decide", "approvals:manage", "members:read", "departments:read"],
    }],
  }),
}));

vi.mock("./approvalsApi.js", () => ({
  approvalsApi: {
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    decide: vi.fn(),
    resubmit: vi.fn(),
    cancel: vi.fn(),
  },
}));

vi.mock("../operations/operationsApi.js", () => ({
  departmentApi: { list: vi.fn() },
  peopleApi: { list: vi.fn() },
  roleApi: { list: vi.fn() },
}));

const page = (items = []) => ({ items, pagination: { page: 1, limit: 20, total: items.length, pages: 1 } });
const request = {
  _id: "request-a",
  title: "Budget review",
  description: "Review Q1 allocation",
  status: "pending",
  departmentId: { name: "Finance" },
  requesterMembershipId: { _id: "member-b", userId: { displayName: "Requester" } },
  activeStepIndex: 0,
  approverSteps: [{ approverMembershipIds: [{ _id: "member-a", userId: { displayName: "Approver" } }], status: "pending", openedAt: "2026-01-01T10:00:00Z" }],
  revision: 1,
  createdAt: "2026-01-01T10:00:00Z",
};

describe("approval management UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    approvalsApi.list.mockResolvedValue(page());
    approvalsApi.get.mockResolvedValue({ request, actions: [] });
    approvalsApi.create.mockResolvedValue({ _id: request._id });
    approvalsApi.decide.mockResolvedValue(request);
    departmentApi.list.mockResolvedValue(page([{ _id: "department-a", name: "Finance" }]));
    peopleApi.list.mockResolvedValue(page([
      { _id: "member-a", status: "active", userId: { displayName: "Approver One" }, roleId: { name: "Manager / HOD" } },
      { _id: "member-c", status: "active", userId: { displayName: "Approver Two" }, roleId: { name: "Manager / HOD" } },
    ]));
    roleApi.list.mockResolvedValue([{ _id: "role-manager", name: "Manager / HOD", permissions: ["approvals:decide"] }]);
  });

  it("shows truthful empty inbox and supports a submitted-request view", async () => {
    render(<MemoryRouter><ApprovalsPage /></MemoryRouter>);
    expect(await screen.findByText("No approval requests need your decision.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Submitted by me" }));
    await waitFor(() => expect(approvalsApi.list).toHaveBeenLastCalledWith("org-a", { page: 1, limit: 20, view: "submitted" }));
  });

  it("submits a request with sequential approver levels", async () => {
    render(<MemoryRouter><ApprovalsPage /></MemoryRouter>);
    await screen.findByLabelText("Request title");
    fireEvent.change(screen.getByLabelText("Request title"), { target: { value: "Budget review" } });
    fireEvent.change(screen.getByLabelText("Department"), { target: { value: "department-a" } });
    fireEvent.change(screen.getByLabelText("Approver"), { target: { value: "member-a" } });
    fireEvent.click(screen.getByRole("button", { name: "Add sequential level" }));
    fireEvent.change(screen.getAllByLabelText("Approver")[1], { target: { value: "member-c" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit request" }));
    await waitFor(() => expect(approvalsApi.create).toHaveBeenCalledWith("org-a", expect.objectContaining({
      title: "Budget review",
      departmentId: "department-a",
      approverLevels: [
        { type: "member", membershipId: "member-a" },
        { type: "member", membershipId: "member-c" },
      ],
    })));
  });

  it("renders approval history and submits decisions only through the decision API", async () => {
    render(<MemoryRouter initialEntries={["/approvals/request-a"]}>
      <Routes><Route path="/approvals/:requestId" element={<ApprovalsPage />} /></Routes>
    </MemoryRouter>);
    expect(await screen.findByRole("heading", { name: "Budget review" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(approvalsApi.decide).toHaveBeenCalledWith("org-a", "request-a", "approve", ""));
  });
});
