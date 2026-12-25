// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ acceptInvite: vi.fn() }));
vi.mock("@/app/invite/[id]/actions", () => ({ acceptInvite: m.acceptInvite }));

import { AcceptInviteForm } from "./AcceptInviteForm";
import { OpenInvites } from "./OpenInvites";

const ID = "0b9f2c1e-4d3a-4f5b-8c7d-1e2f3a4b5c6d";

afterEach(cleanup);
beforeEach(() => vi.clearAllMocks());

const form = (needsPassword: boolean) => (
  <AcceptInviteForm
    inviteId={ID}
    restaurant="Run Xyz"
    email="o@x.test"
    needsPassword={needsPassword}
  />
);

describe("AcceptInviteForm", () => {
  it("an existing user sees the name prefilled with Owner and no password fields", () => {
    render(form(false));
    expect((screen.getByLabelText(/Display name/) as HTMLInputElement).value).toBe("Owner");
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(screen.getByText("Signed in as o@x.test")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Accept invitation" })).toBeTruthy();
  });

  it("someone without a password also sets a password, typed twice, with the right autocomplete", () => {
    render(form(true));
    const pw = screen.getByLabelText(/^Password/, { selector: "#invite-new-password" });
    expect(pw.getAttribute("type")).toBe("password");
    expect(pw.getAttribute("autocomplete")).toBe("new-password");
    expect(screen.getByLabelText(/Password again/)).toBeTruthy();
  });

  it("submits the invite id with the typed values", async () => {
    m.acceptInvite.mockResolvedValue({ ok: false, error: "email_mismatch" });
    render(form(false));
    fireEvent.change(screen.getByLabelText(/Display name/), { target: { value: "Ana" } });
    fireEvent.click(screen.getByRole("button", { name: "Accept invitation" }));
    await waitFor(() => expect(m.acceptInvite).toHaveBeenCalled());
    const data = m.acceptInvite.mock.calls[0]![1] as FormData;
    expect(data.get("invite_id")).toBe(ID);
    expect(data.get("display_name")).toBe("Ana");
  });

  it("shows an error as an alert with the Error: word and an icon", async () => {
    m.acceptInvite.mockResolvedValue({ ok: false, error: "invite_unusable" });
    render(form(false));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Accept invitation" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Error:");
    expect(alert.textContent).toContain("This invite can't be used");
    expect(alert.querySelector("svg")).not.toBeNull();
  });

  it("keeps the typed values and shows the set-a-password-first message on password_required", async () => {
    m.acceptInvite.mockResolvedValue({ ok: false, error: "password_required" });
    render(form(true));
    for (const id of ["invite-new-password", "invite-confirm-password"]) {
      fireEvent.change(document.getElementById(id)!, { target: { value: "Str0ng!pass1" } });
    }
    fireEvent.change(screen.getByLabelText(/Display name/), { target: { value: "Ana" } });
    fireEvent.click(screen.getByRole("button", { name: "Accept invitation" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("Set a password first"),
    );
    expect((screen.getByLabelText(/Display name/) as HTMLInputElement).value).toBe("Ana");
    expect((document.getElementById("invite-new-password") as HTMLInputElement).value).toBe(
      "Str0ng!pass1",
    );
  });

  it("shows the password rule message from the server", async () => {
    m.acceptInvite.mockResolvedValue({
      ok: false,
      error: "invalid_input",
      detail: "The passwords do not match",
    });
    render(form(true));
    for (const id of ["invite-new-password", "invite-confirm-password"]) {
      fireEvent.change(document.getElementById(id)!, { target: { value: "Str0ng!pass1" } });
    }
    fireEvent.click(screen.getByRole("button", { name: "Accept invitation" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("The passwords do not match"),
    );
  });
});

describe("OpenInvites", () => {
  it("renders nothing without invites", () => {
    const { container } = render(<OpenInvites invites={[]} />);
    expect(container.textContent).toBe("");
  });

  it("lists each invite with its expiry and a link to /invite/<id> named for the restaurant", () => {
    render(
      <OpenInvites
        invites={[
          {
            id: ID,
            tenant_name: "Run Xyz",
            tenant_slug: "run-xyz",
            expires_at: "2027-01-08T00:00:00+00:00",
          },
        ]}
      />,
    );
    expect(screen.getByText("Run Xyz")).toBeTruthy();
    expect(screen.getByText("Expires 8 Jan 2027")).toBeTruthy();
    const link = screen.getByRole("link", { name: "Review and accept the invitation to Run Xyz" });
    expect(link.getAttribute("href")).toBe(`/invite/${ID}`);
  });
});
