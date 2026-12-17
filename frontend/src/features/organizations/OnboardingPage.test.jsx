import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { organizationApi } = vi.hoisted(() => ({
  organizationApi: {
    getCurrent: vi.fn(),
    updateProfile: vi.fn(),
    completeOnboarding: vi.fn(),
  },
}));

vi.mock("./organizationApi.js", () => ({ organizationApi }));

import { OnboardingPage } from "./OnboardingPage.jsx";
import { useSessionStore } from "../../state/sessionStore.js";

describe("organization onboarding", () => {
  beforeEach(() => {
    useSessionStore.setState({
      user: { displayName: "Organization Owner" },
      organizations: [{ id: "org-1", role: "Organization Admin" }],
      activeOrganizationId: "org-1",
      status: "authenticated",
      error: null,
    });
    organizationApi.getCurrent.mockReset().mockResolvedValue({
      id: "org-1",
      name: "Example College",
      slug: "example-college",
      type: "college",
      onboardingState: "not_started",
      settings: { timeZone: "UTC", locale: "en" },
    });
    organizationApi.updateProfile.mockReset().mockResolvedValue({});
    organizationApi.completeOnboarding.mockReset().mockResolvedValue({});
  });

  it("saves organization configuration before requesting onboarding completion", async () => {
    render(<MemoryRouter><OnboardingPage /></MemoryRouter>);
    await screen.findByDisplayValue("Example College");
    fireEvent.change(screen.getByLabelText("Time zone"), { target: { value: "Asia/Kolkata" } });
    fireEvent.change(screen.getByLabelText("Locale"), { target: { value: "en-IN" } });
    fireEvent.click(screen.getByRole("button", { name: /complete setup/i }));

    await waitFor(() => expect(organizationApi.updateProfile).toHaveBeenCalledWith("org-1", {
      name: "Example College",
      type: "college",
      timeZone: "Asia/Kolkata",
      locale: "en-IN",
    }));
    expect(organizationApi.completeOnboarding).toHaveBeenCalledWith("org-1");
  });
});
