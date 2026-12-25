// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const adminSignIn = vi.fn();
const adminReauth = vi.fn();
vi.mock("@/app/admin/actions", () => ({
  adminSignIn: (...a: unknown[]) => adminSignIn(...a),
  adminReauth: (...a: unknown[]) => adminReauth(...a),
  adminSignOut: vi.fn(),
}));

import { AdminHeader } from "./AdminHeader";
import { AdminLoginForm } from "./AdminLoginForm";
import { AdminReauthForm } from "./AdminReauthForm";

describe("AdminLoginForm", () => {
  it("has labelled email and password fields and a submit button", () => {
    render(<AdminLoginForm />);
    expect((screen.getByLabelText(/Email/) as HTMLInputElement).type).toBe("email");
    expect((screen.getByLabelText(/Password/) as HTMLInputElement).type).toBe("password");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("passes next as a hidden field only when given", () => {
    const { container, rerender } = render(<AdminLoginForm />);
    expect(container.querySelector('input[name="next"]')).toBeNull();
    rerender(<AdminLoginForm next="/admin/tenants/x" />);
    expect((container.querySelector('input[name="next"]') as HTMLInputElement).value).toBe(
      "/admin/tenants/x",
    );
  });
});

describe("AdminReauthForm", () => {
  it("asks only for the password", () => {
    render(<AdminReauthForm next="/admin" />);
    expect(screen.getByLabelText(/Password/)).toBeTruthy();
    expect(screen.queryByLabelText(/Email/)).toBeNull();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeTruthy();
  });
});

describe("AdminHeader", () => {
  it("shows who is signed in and a sign-out button", () => {
    render(<AdminHeader email="admin@platform.test" />);
    expect(screen.getByText("admin@platform.test")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Platform admin" }).getAttribute("href")).toBe(
      "/admin",
    );
  });
});
