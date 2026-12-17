import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InviteAcceptancePage } from "./InviteAcceptancePage.jsx";

const { acceptInvitation } = vi.hoisted(() => ({ acceptInvitation: vi.fn() }));

vi.mock("../../state/sessionStore.js", () => ({
  useSessionStore: (selector) => selector({ status: "unauthenticated", acceptInvitation }),
}));

describe("invitation acceptance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    acceptInvitation.mockResolvedValue(undefined);
  });

  it("creates an account using the one-time token and entered identity", async () => {
    render(<MemoryRouter initialEntries={["/invite/accept?token=one-time-token"]}><InviteAcceptancePage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "New Member" } });
    fireEvent.change(screen.getByLabelText("Create a password"), { target: { value: "a secure passphrase" } });
    fireEvent.click(screen.getByRole("button", { name: /create account and join/i }));

    await waitFor(() => expect(acceptInvitation).toHaveBeenCalledWith({
      invitationToken: "one-time-token",
      displayName: "New Member",
      password: "a secure passphrase",
    }));
  });

  it("explains when an invitation link has no token", () => {
    render(<MemoryRouter initialEntries={["/invite/accept"]}><InviteAcceptancePage /></MemoryRouter>);
    expect(screen.getByRole("alert")).toHaveTextContent("missing its token");
    expect(screen.queryByRole("button", { name: /create account and join/i })).not.toBeInTheDocument();
  });
});
