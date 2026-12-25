// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AdminError } from "./AdminError";

describe("AdminError", () => {
  it("announces the error with an Error prefix", () => {
    render(<AdminError error="invalid_credentials" />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Error:");
    expect(alert.textContent).toContain("Wrong email or password.");
  });
  it("links to sign-in again when the session ended", () => {
    render(<AdminError error="signed_out" next="/admin" />);
    expect(screen.getByRole("link", { name: "Sign in again" }).getAttribute("href")).toBe(
      "/admin/login?next=%2Fadmin",
    );
  });
  it("has no link for other errors", () => {
    render(<AdminError error="open_orders" />);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
