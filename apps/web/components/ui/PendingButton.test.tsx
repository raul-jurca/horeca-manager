// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PendingButton } from "./PendingButton";

afterEach(cleanup);

describe("PendingButton", () => {
  it("shows the idle label and is enabled when not pending", () => {
    render(
      <PendingButton pending={false} pendingLabel="Saving…">
        Save
      </PendingButton>,
    );
    const button = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-busy")).toBeNull();
  });

  it("shows the pending label, is disabled and busy", () => {
    render(
      <PendingButton pending pendingLabel="Saving…">
        Save
      </PendingButton>,
    );
    const button = screen.getByRole("button", { name: "Saving…" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
  });

  it("keeps both labels in the button so its width does not change", () => {
    const { rerender } = render(
      <PendingButton pending={false} pendingLabel="Saving…">
        Save
      </PendingButton>,
    );
    const before = screen.getByRole("button").textContent;
    rerender(
      <PendingButton pending pendingLabel="Saving…">
        Save
      </PendingButton>,
    );
    expect(screen.getByRole("button").textContent).toBe(before);
    expect(before).toBe("SaveSaving…");
  });

  it("stays disabled when the caller disables it", () => {
    render(
      <PendingButton pending={false} pendingLabel="Saving…" disabled>
        Save
      </PendingButton>,
    );
    expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(true);
  });
});
