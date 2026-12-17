import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LandingPage } from "./LandingPage.jsx";

describe("NEXORA landing page", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.removeAttribute("data-theme");
  });

  it("explains the product and links into the workspace", () => {
    render(<MemoryRouter><LandingPage /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: /make every operation work better/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /create your workspace/i })).toHaveAttribute("href", "/register");
    expect(screen.getByText(/evidence before advice/i)).toBeInTheDocument();
  });

  it("allows the visitor to choose and persist a theme", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    render(<MemoryRouter><LandingPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Purple theme" }));
    expect(screen.getByRole("button", { name: "Purple theme" })).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement).toHaveAttribute("data-theme", "purple");
    expect(setItem).toHaveBeenCalledWith("nexora-theme", "purple");
  });
});

