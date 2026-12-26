// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ list: vi.fn(), clear: vi.fn(), notify: vi.fn() }));
vi.mock("@/lib/offline/idb-store", () => ({
  browserStore: () => ({ list: m.list, clear: m.clear }),
}));
vi.mock("@/lib/offline/channel", () => ({ notifyQueueChanged: m.notify }));

import { SignOutButton } from "./SignOutButton";

const scope = { tenantId: "t", userId: "u" };
const setup = (withScope = true) => {
  const action = vi.fn();
  render(
    <SignOutButton action={action} tenantSlug="bistro" scope={withScope ? scope : undefined} />,
  );
  return action;
};

beforeEach(() => {
  vi.clearAllMocks();
  m.list.mockResolvedValue([]);
  m.clear.mockResolvedValue(0);
});

describe("SignOutButton (spec 007 AC 32)", () => {
  it("signs out at once when nothing is unsent", async () => {
    const action = setup();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(m.clear).not.toHaveBeenCalled();
  });

  it("asks first, with the count, and signs out only after the waiter agrees to lose them", async () => {
    m.list.mockResolvedValue([{}, {}, {}]);
    const action = setup();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    const dialog = await screen.findByRole("dialog", { name: "Unsent changes" });
    expect(dialog.textContent).toContain("3 unsent changes on this device will be lost");
    expect(action).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sign out and lose them" }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(m.clear).toHaveBeenCalledWith(scope);
    expect(m.notify).toHaveBeenCalledWith(scope);
  });

  it("stays signed in, keeping the changes, when the waiter cancels", async () => {
    m.list.mockResolvedValue([{}]);
    const action = setup();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    expect(action).not.toHaveBeenCalled();
    expect(m.clear).not.toHaveBeenCalled();
  });

  it("is the plain form without a scope", async () => {
    const action = setup(false);
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(m.list).not.toHaveBeenCalled();
  });
});
