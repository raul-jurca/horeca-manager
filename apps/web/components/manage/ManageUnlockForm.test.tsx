// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MANAGE_ACCESS_ERRORS } from "@repo/shared";
import { MANAGE_COPY } from "@/lib/copy/manage";

const manageUnlock = vi.fn();
vi.mock("@/app/r/[tenant]/manage/actions", () => ({
  manageUnlock: (...a: unknown[]) => manageUnlock(...a),
}));

import { ManageUnlockForm } from "./ManageUnlockForm";

const base = {
  tenant: "bistro",
  email: "maria@bistro.test",
  demoPassword: null,
  next: null,
  backHref: "/r/bistro/pos",
  signInHref: "/r/bistro/login?next=%2Fmanage",
};

afterEach(() => {
  cleanup();
  manageUnlock.mockReset();
});

function submit(value = "pw") {
  fireEvent.change(screen.getByLabelText(/Password/), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
}

describe("ManageUnlockForm", () => {
  it("shows the session email in the label and a password field that browsers can fill", () => {
    render(<ManageUnlockForm {...base} />);
    const input = screen.getByLabelText(/^Password for maria@bistro.test/) as HTMLInputElement;
    expect(input.type).toBe("password");
    expect(input.autocomplete).toBe("current-password");
    expect(input.name).toBe("password");
    expect(screen.queryByLabelText(/^Email/)).toBeNull();
    expect(document.querySelector('input[name="tenant"]')?.getAttribute("value")).toBe("bistro");
  });

  it("sends the sanitised next as a hidden field only when there is one", () => {
    const { rerender } = render(<ManageUnlockForm {...base} />);
    expect(document.querySelector('input[name="next"]')).toBeNull();
    rerender(<ManageUnlockForm {...base} next="/manage/qr" />);
    expect(document.querySelector('input[name="next"]')?.getAttribute("value")).toBe("/manage/qr");
  });

  it("shows the demo password only when the server gave one", () => {
    const { rerender } = render(<ManageUnlockForm {...base} />);
    expect(screen.queryByText(/Demo: the password is/)).toBeNull();
    rerender(<ManageUnlockForm {...base} demoPassword="Password@123!" />);
    expect(screen.getByText(/Demo: the password is/).textContent).toContain("Password@123!");
  });

  const SHOWN = MANAGE_ACCESS_ERRORS.filter((k) => k !== "too_many_attempts");
  it.each(SHOWN)("shows the message of %s and keeps the form usable", async (key) => {
    manageUnlock.mockResolvedValue({ ok: false, error: key });
    render(<ManageUnlockForm {...base} />);
    submit();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(MANAGE_COPY.errors[key]);
    expect(alert.textContent).toContain("Error:");
    await waitFor(() => {
      expect((screen.getByRole("button", { name: "Unlock" }) as HTMLButtonElement).disabled).toBe(
        false,
      );
    });
  });

  it("puts the focus back in the field after a wrong password", async () => {
    manageUnlock.mockResolvedValue({ ok: false, error: "wrong_password" });
    render(<ManageUnlockForm {...base} />);
    submit();
    await screen.findByRole("alert");
    await waitFor(() => expect(document.activeElement?.id).toBe("manage-password"));
  });

  it("locks the form on too_many_attempts with the 15 minute message", async () => {
    manageUnlock.mockResolvedValue({ ok: false, error: "too_many_attempts" });
    render(<ManageUnlockForm {...base} />);
    submit();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("try again in 15 minutes");
    expect((screen.getByRole("button", { name: "Unlock" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByLabelText(/Password/) as HTMLInputElement).disabled).toBe(true);
  });

  it("offers a way back to sign in when the session ended", async () => {
    manageUnlock.mockResolvedValue({ ok: false, error: "signed_out" });
    render(<ManageUnlockForm {...base} />);
    submit();
    const link = await screen.findByRole("link", { name: "Sign in again" });
    expect(link.getAttribute("href")).toBe(base.signInHref);
  });

  it("shows a busy button while the action runs", async () => {
    let finish: (v: unknown) => void = () => {};
    manageUnlock.mockReturnValue(new Promise((r) => (finish = r)));
    render(<ManageUnlockForm {...base} />);
    submit();
    const busy = (await screen.findByRole("button", { name: "Unlocking…" })) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(busy.getAttribute("aria-busy")).toBe("true");
    finish({ ok: false, error: "wrong_password" });
    await screen.findByRole("alert");
  });
});
