// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/admin/actions", () => ({ adminSignOut: vi.fn() }));

import { AdminHeader } from "./AdminHeader";

describe("AdminHeader", () => {
  it("the signed-in email links to My account, with a 44px target", () => {
    render(<AdminHeader email="admin@platform.test" />);
    const link = screen.getByRole("link", { name: "My account (admin@platform.test)" });
    expect(link.getAttribute("href")).toBe("/admin/account");
    expect(link.className).toContain("min-h-11");
  });
});
