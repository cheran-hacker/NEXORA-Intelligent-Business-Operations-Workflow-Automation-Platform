import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { authApi } = vi.hoisted(() => ({
  authApi: {
    login: vi.fn(),
    register: vi.fn(),
    session: vi.fn(),
    logout: vi.fn(),
  },
}));

vi.mock("./authApi.js", () => ({ authApi }));

import { AuthPage } from "./AuthPage.jsx";
import { useSessionStore } from "../../state/sessionStore.js";

describe("organization registration and login UI", () => {
  beforeEach(() => {
    useSessionStore.setState({
      user: null,
      organizations: [],
      activeOrganizationId: null,
      status: "unauthenticated",
      error: null,
    });
    authApi.register.mockReset().mockResolvedValue({
      user: { id: "user-1", email: "owner@example.test", displayName: "Owner" },
      organization: { id: "org-1", name: "Example College", type: "college" },
      membership: { id: "membership-1", role: "Organization Admin", permissions: ["organization:manage"] },
    });
    authApi.login.mockReset().mockResolvedValue({ id: "user-1" });
    authApi.session.mockReset().mockResolvedValue({
      user: { id: "user-1", email: "owner@example.test", displayName: "Owner" },
      organizations: [],
    });
  });

  it("submits a real organization registration request with the selected institution type", async () => {
    render(<MemoryRouter><AuthPage mode="register" /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Owner Name" } });
    fireEvent.change(screen.getByLabelText("Organization name"), { target: { value: "Example College" } });
    fireEvent.change(screen.getByLabelText("Organization type"), { target: { value: "college" } });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "owner@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "a secure passphrase" } });
    fireEvent.click(screen.getByRole("button", { name: /create organization/i }));

    await waitFor(() => expect(authApi.register).toHaveBeenCalledWith({
      displayName: "Owner Name",
      email: "owner@example.test",
      password: "a secure passphrase",
      organizationName: "Example College",
      organizationType: "college",
    }));
    expect(useSessionStore.getState().activeOrganizationId).toBe("org-1");
    expect(useSessionStore.getState().user.email).toBe("owner@example.test");
  });
});

