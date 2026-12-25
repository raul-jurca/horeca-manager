// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  requestPasswordReset: vi.fn(),
  resetPassword: vi.fn(),
  updateDisplayName: vi.fn(),
}));

vi.mock("@/app/auth/actions", () => ({
  requestPasswordReset: m.requestPasswordReset,
  resetPassword: m.resetPassword,
}));
vi.mock("@/app/r/[tenant]/account/actions", () => ({ updateDisplayName: m.updateDisplayName }));

import { AccountView } from "./AccountView";
import { DisplayNameForm } from "./DisplayNameForm";
import { ForgotPasswordForm } from "./ForgotPasswordForm";
import { PasswordForm } from "./PasswordForm";
import { ResultNotice } from "./ResultNotice";
import { ResetPasswordForm } from "./ResetPasswordForm";
import { ThemeApplier } from "./ThemeApplier";
import { ThemeForm } from "./ThemeForm";

afterEach(cleanup);

const noop = vi.fn(async () => ({ ok: true as const, data: undefined }));
const themeNoop = vi.fn(async () => ({
  ok: true as const,
  data: { theme: "dark" as const, persisted: true },
}));

describe("ResultNotice", () => {
  it("renders nothing while there is no result; an error is an alert with the 'Error:' word and an icon", () => {
    const { rerender, container } = render(<ResultNotice outcome={null} successText="Saved" />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(container.textContent).toBe("");
    rerender(<ResultNotice outcome={{ ok: false, error: "wrong_password" }} successText="Saved" />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Error: Incorrect email or password.");
    expect(alert.querySelector("svg")).not.toBeNull();
  });

  it("a success is a polite status with the 'Done:' word", () => {
    render(<ResultNotice outcome={{ ok: true }} successText="Saved" />);
    expect(screen.getByRole("status").textContent).toContain("Done: Saved");
  });

  it("shows our own detail text in place of the generic one", () => {
    render(
      <ResultNotice
        outcome={{ ok: false, error: "invalid_input", detail: "The passwords do not match" }}
        successText=""
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("The passwords do not match");
  });
});

describe("PasswordForm", () => {
  it("has a label on every field and the right autocomplete hints", () => {
    render(<PasswordForm action={noop} tenantSlug="bar" locked={false} />);
    expect(screen.getByLabelText(/Current password/).getAttribute("autocomplete")).toBe(
      "current-password",
    );
    expect(screen.getByLabelText(/^New password \*/).getAttribute("autocomplete")).toBe(
      "new-password",
    );
    expect(screen.getByLabelText(/New password again/)).toBeTruthy();
    expect(screen.getByLabelText(/^New password \*/).getAttribute("minlength")).toBe("10");
    expect(screen.getByRole("button", { name: "Change password" })).toBeTruthy();
    expect(document.querySelector<HTMLInputElement>('input[name="tenant"]')?.value).toBe("bar");
  });

  it("demo account: disabled, with the note, and no submit button", () => {
    render(<PasswordForm action={noop} tenantSlug="bistro" locked />);
    for (const label of [/Current password/, /^New password/, /New password again/]) {
      expect((screen.getAllByLabelText(label)[0] as HTMLInputElement).disabled).toBe(true);
    }
    expect(screen.getByText("Demo accounts share one password")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Change password" })).toBeNull();
  });

  it("shows the wrong-password message returned by the action", async () => {
    const action = vi.fn(async () => ({ ok: false as const, error: "wrong_password" as const }));
    render(<PasswordForm action={action} locked={false} />);
    fireEvent.change(screen.getByLabelText(/Current password/), { target: { value: "x" } });
    fireEvent.change(screen.getByLabelText(/^New password \*/), {
      target: { value: "new-password-12" },
    });
    fireEvent.change(screen.getByLabelText(/New password again/), {
      target: { value: "new-password-12" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("Incorrect email or password."),
    );
  });
});

describe("DisplayNameForm", () => {
  it("demo account: disabled field with the note, no button", () => {
    render(<DisplayNameForm tenantSlug="bistro" initialName="Ioana Marin" locked />);
    const input = screen.getByLabelText(/Display name/) as HTMLInputElement;
    expect(input.disabled).toBe(true);
    expect(input.value).toBe("Ioana Marin");
    expect(screen.getByText("Demo accounts share one profile")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save name" })).toBeNull();
  });

  it("editable: prefilled, limited to 40 characters, with a save button", () => {
    render(<DisplayNameForm tenantSlug="bar" initialName="Ana" locked={false} />);
    const input = screen.getByLabelText(/Display name/) as HTMLInputElement;
    expect(input.value).toBe("Ana");
    expect(input.maxLength).toBe(40);
    expect(screen.getByRole("button", { name: "Save name" })).toBeTruthy();
  });
});

describe("ThemeForm", () => {
  it("is a radio group with System, Light and Dark, and the current one selected", () => {
    render(<ThemeForm action={themeNoop} current="dark" />);
    const group = screen.getByRole("group", { name: "Colour theme" });
    expect(group).toBeTruthy();
    const radios = screen.getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((r) => r.value)).toEqual(["system", "light", "dark"]);
    expect(radios.map((r) => r.checked)).toEqual([false, false, true]);
    expect(screen.getByRole("radio", { name: /System/ })).toBeTruthy();
  });
});

describe("ThemeForm for a demo account", () => {
  beforeEach(() => window.localStorage.clear());

  it("says nothing is saved, and keeps the choice in this browser", async () => {
    const action = vi.fn(async () => ({
      ok: true as const,
      data: { theme: "dark" as const, persisted: false },
    }));
    render(<ThemeForm action={action} current="system" locked />);
    expect(screen.getByText("Demo accounts don't save settings")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Dark/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save theme" }));
    await waitFor(() => expect(window.localStorage.getItem("hm-demo-theme")).toBe("dark"));
    expect((screen.getByRole("radio", { name: /Dark/ }) as HTMLInputElement).checked).toBe(true);
  });

  it("a normal account writes nothing to localStorage", async () => {
    render(<ThemeForm action={themeNoop} current="system" />);
    fireEvent.click(screen.getByRole("button", { name: "Save theme" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("saved"));
    expect(window.localStorage.getItem("hm-demo-theme")).toBeNull();
    expect(screen.queryByText("Demo accounts don't save settings")).toBeNull();
  });
});

describe("AccountView", () => {
  it("shows the email read-only; the admin variant has no display name", () => {
    render(
      <AccountView
        email="admin@platform.test"
        locked={false}
        theme="system"
        passwordAction={noop}
        themeAction={themeNoop}
      />,
    );
    const email = screen.getByLabelText("Email") as HTMLInputElement;
    expect(email.readOnly).toBe(true);
    expect(email.value).toBe("admin@platform.test");
    expect(screen.queryByLabelText(/Display name/)).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "My account" })).toBeTruthy();
  });
});

describe("ForgotPasswordForm", () => {
  it("answers with the same neutral text, whatever the server did", async () => {
    m.requestPasswordReset.mockResolvedValue({ ok: true, data: undefined });
    render(<ForgotPasswordForm tenant="bar" backHref="/r/bar/login" />);
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "x@y.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain(
        "If an account exists, we sent a link.",
      ),
    );
    expect(screen.getByRole("link", { name: "Back to sign in" }).getAttribute("href")).toBe(
      "/r/bar/login",
    );
  });
});

describe("ResetPasswordForm", () => {
  it("offers a chooser when the user belongs to several restaurants", async () => {
    m.resetPassword.mockResolvedValue({
      ok: true,
      data: {
        kind: "tenants",
        tenants: [
          { name: "Bar", href: "/r/bar/pos" },
          { name: "Cafe", href: "/r/cafe/pos" },
        ],
      },
    });
    render(<ResetPasswordForm />);
    fireEvent.change(screen.getByLabelText(/^New password \*/), {
      target: { value: "new-password-12" },
    });
    fireEvent.change(screen.getByLabelText(/New password again/), {
      target: { value: "new-password-12" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save password" }));
    const bar = await screen.findByRole("link", { name: "Bar" });
    expect(bar.getAttribute("href")).toBe("/r/bar/pos");
    expect(screen.getByRole("link", { name: "Cafe" }).getAttribute("href")).toBe("/r/cafe/pos");
    expect(screen.queryAllByRole("heading", { level: 1 })).toHaveLength(0);
  });
});

describe("ThemeApplier", () => {
  let dark = false;
  const listeners = new Set<() => void>();
  beforeEach(() => {
    dark = false;
    listeners.clear();
    document.documentElement.removeAttribute("data-theme");
    window.matchMedia = ((query: string) => ({
      get matches() {
        return dark && query.includes("dark");
      },
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    })) as unknown as typeof window.matchMedia;
  });
  const attr = () => document.documentElement.getAttribute("data-theme");

  it("sets an explicit theme and removes it when the user leaves the staff screens", () => {
    const { unmount } = render(<ThemeApplier theme="dark" />);
    expect(attr()).toBe("dark");
    unmount();
    expect(attr()).toBeNull();
  });

  it("system follows prefers-color-scheme, also when the device switches", () => {
    render(<ThemeApplier theme="system" />);
    expect(attr()).toBe("light");
    dark = true;
    listeners.forEach((fn) => fn());
    expect(attr()).toBe("dark");
  });

  it("local (demo): the browser's choice wins over the saved theme", () => {
    window.localStorage.setItem("hm-demo-theme", "dark");
    render(<ThemeApplier theme="light" local />);
    expect(attr()).toBe("dark");
  });

  it("not local: a stored demo choice is ignored", () => {
    window.localStorage.setItem("hm-demo-theme", "dark");
    render(<ThemeApplier theme="light" />);
    expect(attr()).toBe("light");
  });

  it("an explicit theme ignores the device", () => {
    dark = true;
    render(<ThemeApplier theme="light" />);
    expect(attr()).toBe("light");
    expect(listeners.size).toBe(0);
  });
});
