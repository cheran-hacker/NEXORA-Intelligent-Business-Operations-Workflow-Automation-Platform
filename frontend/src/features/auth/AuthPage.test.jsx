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

  it("validates steps, supports organization type selection, password toggle, and submits registration", async () => {
    render(<MemoryRouter><AuthPage mode="register" /></MemoryRouter>);

    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute("href", "/login");

    // Step 1 validation blocks advancing on empty/short fields
    fireEvent.click(screen.getByRole("button", { name: /next: organization details/i }));
    expect(screen.getByText(/enter your full name/i)).toBeInTheDocument();
    expect(screen.getByText(/password must be at least 12 characters/i)).toBeInTheDocument();

    const passwordInput = screen.getByLabelText("Password");
    expect(passwordInput).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: /show password/i }));
    expect(passwordInput).toHaveAttribute("type", "text");
    fireEvent.click(screen.getByRole("button", { name: /hide password/i }));
    expect(passwordInput).toHaveAttribute("type", "password");

    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Owner Name" } });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "owner@example.test" } });
    fireEvent.change(passwordInput, { target: { value: "a secure passphrase" } });
    fireEvent.click(screen.getByRole("button", { name: /next: organization details/i }));

    // Step 2: Organization type cards + validation + Previous/Next
    const collegeCard = screen.getByRole("radio", { name: /college/i });
    fireEvent.click(collegeCard);
    expect(collegeCard).toHaveAttribute("aria-checked", "true");

    fireEvent.click(screen.getByRole("button", { name: /next: review & create/i }));
    expect(screen.getByText(/enter your organization name/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Organization name"), { target: { value: "Example College" } });
    fireEvent.click(screen.getByRole("button", { name: /previous/i }));
    expect(screen.getByLabelText("Your name")).toHaveValue("Owner Name");
    fireEvent.click(screen.getByRole("button", { name: /next: organization details/i }));
    fireEvent.click(screen.getByRole("button", { name: /next: review & create/i }));

    // Step 3: Review summary & submit
    expect(screen.getByText("Workspace Setup Summary")).toBeInTheDocument();
    expect(screen.getByText("Owner Name")).toBeInTheDocument();
    expect(screen.getByText("Example College")).toBeInTheDocument();
    expect(screen.getByText("College")).toBeInTheDocument();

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

  it("surfaces API registration errors on submit", async () => {
    authApi.register.mockRejectedValueOnce(new Error("An account with this email already exists."));
    render(<MemoryRouter><AuthPage mode="register" /></MemoryRouter>);

    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Owner Name" } });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "owner@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "a secure passphrase" } });
    fireEvent.click(screen.getByRole("button", { name: /next: organization details/i }));
    fireEvent.change(screen.getByLabelText("Organization name"), { target: { value: "Acme Corp" } });
    fireEvent.click(screen.getByRole("button", { name: /next: review & create/i }));
    fireEvent.click(screen.getByRole("button", { name: /create organization/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("An account with this email already exists.");
  });

  it("supports role perspective cards, password visibility toggle, and real login submission", async () => {
    render(<MemoryRouter><AuthPage mode="login" /></MemoryRouter>);

    expect(screen.getByRole("button", { name: /super admin/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /organization admin/i })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /manager \/ hod/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /employee \/ faculty/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /manager \/ hod/i }));
    expect(screen.getByRole("button", { name: /manager \/ hod/i })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/signing in as manager \/ hod/i)).toBeInTheDocument();

    const passwordInput = screen.getByLabelText("Password");
    expect(passwordInput).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: /show password/i }));
    expect(passwordInput).toHaveAttribute("type", "text");
    fireEvent.click(screen.getByRole("button", { name: /hide password/i }));
    expect(passwordInput).toHaveAttribute("type", "password");

    expect(screen.getByRole("link", { name: /create an organization/i })).toHaveAttribute("href", "/register");

    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "hod@example.test" } });
    fireEvent.change(passwordInput, { target: { value: "valid-password" } });
    fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }));

    await waitFor(() => expect(authApi.login).toHaveBeenCalledWith({
      email: "hod@example.test",
      password: "valid-password",
    }));
    expect(useSessionStore.getState().status).toBe("authenticated");
  });

  it("surfaces API login errors without bypassing authentication", async () => {
    authApi.login.mockRejectedValueOnce(new Error("Email or password is incorrect."));
    render(<MemoryRouter><AuthPage mode="login" /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "bad@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: /^sign in$/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is incorrect.");
  });
});

