import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { changePassword, passwordUpdateError, saveTheme, setNewPassword, type Actor } from "./core";

const calls: string[] = [];
const m = {
  rpc: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
  upsert: vi.fn(),
};
const actor = (locked = false): Actor =>
  ({
    userId: "u1",
    locked,
    supabase: {
      rpc: (...a: unknown[]) => (calls.push("verify"), m.rpc(...a)),
      auth: {
        updateUser: (...a: unknown[]) => (calls.push("updateUser"), m.updateUser(...a)),
        signOut: (...a: unknown[]) => (calls.push("signOut"), m.signOut(...a)),
      },
      from: () => ({ upsert: m.upsert }),
    },
  }) as unknown as Actor;

const input = {
  current_password: "old-password-1",
  new_password: "new-password-12",
  confirm_password: "new-password-12",
};

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  m.rpc.mockResolvedValue({ data: true, error: null });
  m.updateUser.mockResolvedValue({ error: null });
  m.signOut.mockResolvedValue({ error: null });
  m.upsert.mockResolvedValue({ error: null });
});

describe("changePassword", () => {
  it("refuses a demo account before anything else", async () => {
    await expect(changePassword(actor(true), input)).resolves.toEqual({
      ok: false,
      error: "demo_account_locked",
    });
    expect(calls).toEqual([]);
  });

  it("verifies, updates with current_password, then signs out the other sessions, in that order", async () => {
    await expect(changePassword(actor(), input)).resolves.toEqual({ ok: true, data: undefined });
    expect(calls).toEqual(["verify", "updateUser", "signOut"]);
    expect(m.rpc).toHaveBeenCalledWith("verify_my_password", { p: "old-password-1" });
    expect(m.updateUser).toHaveBeenCalledWith({
      password: "new-password-12",
      current_password: "old-password-1",
      data: { password_set: true },
    });
    expect(m.signOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it("a wrong current password is the generic wrong_password and never reaches Auth", async () => {
    m.rpc.mockResolvedValue({ data: false, error: null });
    await expect(changePassword(actor(), input)).resolves.toEqual({
      ok: false,
      error: "wrong_password",
    });
    expect(calls).toEqual(["verify"]);
  });

  it("maps PW001 to too_many_attempts and other failures to unavailable", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "PW001" } });
    expect(await changePassword(actor(), input)).toEqual({ ok: false, error: "too_many_attempts" });
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
    expect(await changePassword(actor(), input)).toEqual({ ok: false, error: "unavailable" });
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    expect(await changePassword(actor(), input)).toEqual({ ok: false, error: "signed_out" });
    expect(calls).not.toContain("updateUser");
  });

  it.each([
    ["mismatch", { ...input, confirm_password: "other-password-1" }, "The passwords do not match"],
    [
      "too short",
      { ...input, new_password: "short", confirm_password: "short" },
      "Use at least 10",
    ],
    [
      "same as current",
      { ...input, new_password: input.current_password, confirm_password: input.current_password },
      "Choose a password different",
    ],
  ])("rejects %s without a database or Auth call", async (_n, bad, detail) => {
    const res = await changePassword(actor(), bad);
    expect(res).toMatchObject({ ok: false, error: "invalid_input" });
    expect((res as { detail?: string }).detail).toContain(detail);
    expect(calls).toEqual([]);
  });

  it("does not sign out others when updateUser fails", async () => {
    m.updateUser.mockResolvedValue({ error: { status: 422, code: "weak_password" } });
    expect(await changePassword(actor(), input)).toEqual({ ok: false, error: "weak_password" });
    expect(calls).toEqual(["verify", "updateUser"]);
  });

  it("still succeeds when signing out the others fails", async () => {
    m.signOut.mockResolvedValue({ error: { status: 500 } });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await changePassword(actor(), input)).toEqual({ ok: true, data: undefined });
    spy.mockRestore();
  });
});

describe("passwordUpdateError", () => {
  it.each([
    [{ code: "weak_password", status: 422 }, "weak_password"],
    [{ code: "same_password", status: 422 }, "weak_password"],
    [{ code: "current_password_mismatch", status: 400 }, "wrong_password"],
    [{ code: "current_password_required", status: 400 }, "wrong_password"],
    [{ code: "reauthentication_needed", status: 400 }, "reauth_required"],
    [{ code: "session_not_found", status: 403 }, "signed_out"],
    [{ status: 401 }, "signed_out"],
    [{ status: 500 }, "unavailable"],
    [{ status: 429 }, "unavailable"],
    [null, "unavailable"],
  ] as const)("%j -> %s", (error, code) => {
    expect(passwordUpdateError(error)).toBe(code);
  });
});

describe("setNewPassword", () => {
  const set = { new_password: "new-password-12", confirm_password: "new-password-12" };
  it("refuses a demo account first", async () => {
    expect(await setNewPassword(actor(true), set)).toEqual({
      ok: false,
      error: "demo_account_locked",
    });
    expect(calls).toEqual([]);
  });
  it("sets the password without a current one and ends the other sessions", async () => {
    expect(await setNewPassword(actor(), set)).toEqual({ ok: true, data: undefined });
    expect(m.updateUser).toHaveBeenCalledWith({
      password: "new-password-12",
      data: { password_set: true },
    });
    expect(calls).toEqual(["updateUser", "signOut"]);
  });
  it("needs the same password twice", async () => {
    const res = await setNewPassword(actor(), { ...set, confirm_password: "nope" });
    expect(res).toMatchObject({ ok: false, error: "invalid_input" });
    expect(calls).toEqual([]);
  });
});

describe("saveTheme", () => {
  it("upserts the caller's own row", async () => {
    expect(await saveTheme(actor(), { theme: "dark" })).toEqual({
      ok: true,
      data: { theme: "dark", persisted: true },
    });
    expect(m.upsert).toHaveBeenCalledWith(
      { user_id: "u1", theme: "dark" },
      { onConflict: "user_id" },
    );
  });
  it("a locked (demo) account writes nothing and says so", async () => {
    expect(await saveTheme({ ...actor(), locked: true }, { theme: "dark" })).toEqual({
      ok: true,
      data: { theme: "dark", persisted: false },
    });
    expect(m.upsert).not.toHaveBeenCalled();
  });
  it.each(["blue", "", undefined, 3])("rejects the theme %j", async (theme) => {
    expect(await saveTheme(actor(), { theme })).toEqual({ ok: false, error: "invalid_input" });
    expect(m.upsert).not.toHaveBeenCalled();
  });
  it("reports a failed write", async () => {
    m.upsert.mockResolvedValue({ error: { code: "XX" } });
    expect(await saveTheme(actor(), { theme: "light" })).toEqual({
      ok: false,
      error: "unavailable",
    });
  });
});
