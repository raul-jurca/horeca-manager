// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/auth/actions", () => ({ confirmLink: vi.fn() }));

import ConfirmPage from "./page";

async function setup(sp: Record<string, string | string[]>) {
  const el = (await ConfirmPage({ searchParams: Promise.resolve(sp) } as never)) as ReactElement;
  render(el);
}
const hidden = (name: string) =>
  document.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value;

describe("/auth/confirm page", () => {
  it("opening the link only shows a Continue button carrying the token (nothing is used up)", async () => {
    await setup({ token_hash: "abc", type: "recovery", next: "/auth/reset" });
    expect(screen.getByRole("button", { name: "Continue" })).toBeTruthy();
    expect(hidden("token_hash")).toBe("abc");
    expect(hidden("type")).toBe("recovery");
    expect(hidden("next")).toBe("/auth/reset");
  });

  it.each([
    ["no token", { type: "recovery" }],
    ["an unknown type", { token_hash: "abc", type: "signup" }],
    ["an oversized token", { token_hash: "a".repeat(300), type: "recovery" }],
  ])("%s shows the expired message with a way to ask again", async (_n, sp) => {
    await setup(sp);
    expect(screen.getByRole("heading", { name: "This link has expired" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ask for a new link" }).getAttribute("href")).toBe(
      "/forgot-password",
    );
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  });
});
