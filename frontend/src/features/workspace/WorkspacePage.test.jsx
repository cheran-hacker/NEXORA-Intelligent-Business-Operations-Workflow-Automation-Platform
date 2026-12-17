import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { WorkspacePage } from "./WorkspacePage.jsx";

describe("workspace shell", () => {
  it("shows a real no-organization state without fabricated metrics", () => {
    render(<MemoryRouter><WorkspacePage /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: /this account has no organization workspace/i })).toBeInTheDocument();
    expect(screen.getByText(/ask its administrator to invite you/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /create an organization/i })).toHaveAttribute("href", "/register");
  });
});

