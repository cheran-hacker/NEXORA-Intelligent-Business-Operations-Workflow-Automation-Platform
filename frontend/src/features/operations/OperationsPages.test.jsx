import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Navigate, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PeoplePage, RolesPage, NotificationsPage } from "./OperationsPages.jsx";
import { OrganizationProfilePage } from "../organizations/OrganizationProfilePage.jsx";
import { NotFoundPage } from "../system/NotFoundPage.jsx";
import { useSessionStore } from "../../state/sessionStore.js";
import { departmentApi, notificationApi, peopleApi, roleApi } from "./operationsApi.js";
import { organizationApi } from "../organizations/organizationApi.js";

vi.mock("./operationsApi.js", () => ({
  departmentApi: { list: vi.fn() },
  peopleApi: { list: vi.fn(), invitations: vi.fn(), invite: vi.fn() },
  roleApi: { list: vi.fn(), create: vi.fn() },
  notificationApi: { list: vi.fn(), markRead: vi.fn(), markAllRead: vi.fn() },
}));

vi.mock("../organizations/organizationApi.js", () => ({
  organizationApi: { getCurrent: vi.fn(), updateProfile: vi.fn() },
}));

describe("operations, organization profile, and system pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useSessionStore.setState({
      user: { id: "u1", displayName: "Admin User", email: "admin@nexora.test" },
      activeOrganizationId: "org-1",
      organizations: [{
        id: "org-1",
        name: "Example Corp",
        type: "company",
        permissions: ["organization:read", "organization:manage", "members:read", "members:manage", "roles:manage", "notifications:read", "departments:read"],
      }],
      status: "authenticated",
    });
  });

  it("renders OrganizationProfilePage and saves updated settings", async () => {
    organizationApi.getCurrent.mockResolvedValue({
      id: "org-1",
      name: "Example Corp",
      slug: "example-corp",
      type: "company",
      onboardingState: "complete",
      settings: { timeZone: "UTC", locale: "en" },
    });
    organizationApi.updateProfile.mockResolvedValue({
      id: "org-1",
      name: "Example Corp Updated",
      type: "company",
      onboardingState: "complete",
      settings: { timeZone: "UTC", locale: "en" },
    });

    render(<MemoryRouter><OrganizationProfilePage /></MemoryRouter>);
    const nameInput = await screen.findByDisplayValue("Example Corp");
    fireEvent.change(nameInput, { target: { name: "name", value: "Example Corp Updated" } });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(organizationApi.updateProfile).toHaveBeenCalled());
  });

  it("renders PeoplePage with members and sends invitations", async () => {
    peopleApi.list.mockResolvedValue({
      items: [{
        _id: "m1",
        status: "active",
        userId: { displayName: "Alice", email: "alice@nexora.test" },
        roleId: { _id: "r1", name: "Organization Admin" },
        departmentIds: [],
      }],
      pagination: { page: 1, pages: 1, total: 1 },
    });
    peopleApi.invitations.mockResolvedValue({ items: [] });
    peopleApi.invite.mockResolvedValue({ invitation: { id: "inv-1", email: "bob@nexora.test" }, token: "tok-123" });
    roleApi.list.mockResolvedValue([{ _id: "r1", name: "Organization Admin" }]);
    departmentApi.list.mockResolvedValue({ items: [{ _id: "d1", name: "Engineering", code: "ENG" }] });

    render(<MemoryRouter><PeoplePage /></MemoryRouter>);
    expect(await screen.findByText("Alice")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: "bob@nexora.test" } });
    fireEvent.change(screen.getByLabelText(/^role$/i), { target: { value: "r1" } });
    fireEvent.click(screen.getByRole("button", { name: /create invitation/i }));
    await waitFor(() => expect(peopleApi.invite).toHaveBeenCalled());
  });

  it("renders RolesPage and creates a custom role", async () => {
    roleApi.list.mockResolvedValue([{ _id: "r1", name: "Organization Admin", builtIn: true, permissions: ["organization:read"] }]);
    roleApi.create.mockResolvedValue({ _id: "r2", name: "Reviewer", builtIn: false, permissions: ["approvals:read"] });

    render(<MemoryRouter><RolesPage /></MemoryRouter>);
    expect(await screen.findByText("Organization Admin")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/role name/i), { target: { value: "Reviewer" } });
    fireEvent.click(screen.getByRole("button", { name: /create role/i }));
    await waitFor(() => expect(roleApi.create).toHaveBeenCalled());
  });

  it("renders NotificationsPage and marks notifications read", async () => {
    notificationApi.list.mockResolvedValue({
      items: [{ _id: "n1", title: "Task assigned to you", message: "Review Q2 plan", readAt: null, createdAt: "2026-06-15T12:00:00.000Z" }],
      unread: 1,
      pagination: { page: 1, pages: 1, total: 1 },
    });
    notificationApi.markRead.mockResolvedValue({ _id: "n1", readAt: "2026-06-15T12:05:00.000Z" });
    notificationApi.markAllRead.mockResolvedValue({ modifiedCount: 1 });

    render(<MemoryRouter><NotificationsPage /></MemoryRouter>);
    expect(await screen.findByText("Task assigned to you")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^mark read$/i }));
    await waitFor(() => expect(notificationApi.markRead).toHaveBeenCalledWith("org-1", "n1"));

    fireEvent.click(screen.getByRole("button", { name: /mark all as read/i }));
    await waitFor(() => expect(notificationApi.markAllRead).toHaveBeenCalledWith("org-1"));
  });

  it("handles /app redirect and * NotFoundPage route", () => {
    render(
      <MemoryRouter initialEntries={["/app"]}>
        <Routes>
          <Route path="/app" element={<Navigate to="/workspace" replace />} />
          <Route path="/workspace" element={<div>Workspace Target</div>} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("Workspace Target")).toBeInTheDocument();

    render(<MemoryRouter><NotFoundPage /></MemoryRouter>);
    expect(screen.getByText(/this page is not part of this workspace/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /return to nexora/i })).toHaveAttribute("href", "/");
  });
});
