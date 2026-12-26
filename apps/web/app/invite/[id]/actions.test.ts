import { beforeEach, describe, expect, it, vi } from "vitest";

const ID = "0b9f2c1e-4d3a-4f5b-8c7d-1e2f3a4b5c6d";
const USER = "55555555-5555-4555-8555-555555555555";

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  signOut: vi.fn(),
  clear: vi.fn(),
  invitee: vi.fn(),
  setPassword: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

const rl = vi.hoisted(() => ({ take: vi.fn() }));
vi.mock("@/lib/rate-limit/take", () => ({
  takeRateLimits: rl.take,
  requestIp: async () => "198.51.100.7",
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: m.rpc, auth: { signOut: m.signOut } }),
}));
vi.mock("@/lib/auth/reauth-token", () => ({ clearReauthToken: m.clear }));
vi.mock("@/lib/invite/load", () => ({ currentInvitee: m.invitee }));
vi.mock("@/lib/account/core", () => ({ setNewPassword: m.setPassword }));
vi.mock("@/lib/routing/tenant-path.server", () => ({
  tenantHref: async (slug: string, path: string) => `/r/${slug}${path}`,
}));

import { acceptInvite, signOutOfInvite } from "./actions";

const form = (fields: Record<string, string | undefined>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) f.set(k, v);
  return f;
};
const good = { invite_id: ID, display_name: " Ana " };
const accepted = { tenant_slug: "run-xyz", tenant_name: "Run Xyz", member_role: "owner" };

beforeEach(() => {
  vi.clearAllMocks();
  rl.take.mockResolvedValue({ ok: true });
  m.invitee.mockResolvedValue({ userId: USER, email: "a@b.test", needsPassword: false });
  m.rpc.mockResolvedValue({ data: [accepted], error: null });
  m.setPassword.mockResolvedValue({ ok: true, data: undefined });
});

describe("acceptInvite", () => {
  it("an existing user: accepts with the trimmed name as themselves and goes to /manage", async () => {
    await expect(acceptInvite(null, form(good))).rejects.toThrow("REDIRECT:/r/run-xyz/manage");
    expect(m.rpc).toHaveBeenCalledWith("accept_invite", {
      p_invite_id: ID,
      p_display_name: "Ana",
    });
    expect(m.setPassword).not.toHaveBeenCalled();
  });

  it("someone with no password sets it first, then accepts", async () => {
    m.invitee.mockResolvedValue({ userId: USER, email: "a@b.test", needsPassword: true });
    const order: string[] = [];
    m.setPassword.mockImplementation(async () => {
      order.push("password");
      return { ok: true, data: undefined };
    });
    m.rpc.mockImplementation(async () => {
      order.push("accept");
      return { data: [accepted], error: null };
    });
    await expect(
      acceptInvite(
        null,
        form({ ...good, new_password: "Str0ng!pass", confirm_password: "Str0ng!pass" }),
      ),
    ).rejects.toThrow("REDIRECT:/r/run-xyz/manage");
    expect(order).toEqual(["password", "accept"]);
    expect(m.setPassword).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER, locked: false }),
      { new_password: "Str0ng!pass", confirm_password: "Str0ng!pass" },
    );
  });

  it.each([
    ["owner", "/r/run-xyz/manage"],
    ["manager", "/r/run-xyz/manage"],
    ["host", "/r/run-xyz/pos"],
    ["waiter", "/r/run-xyz/pos"],
  ])("a %s lands on %s after accepting", async (role, target) => {
    m.rpc.mockResolvedValue({ data: [{ ...accepted, member_role: role }], error: null });
    await expect(acceptInvite(null, form(good))).rejects.toThrow(`REDIRECT:${target}`);
  });

  it("a new invitee with a refused password is not accepted", async () => {
    m.invitee.mockResolvedValue({ userId: USER, email: "a@b.test", needsPassword: true });
    m.setPassword.mockResolvedValue({
      ok: false,
      error: "invalid_input",
      detail: "The passwords do not match",
    });
    expect(await acceptInvite(null, form(good))).toEqual({
      ok: false,
      error: "invalid_input",
      detail: "The passwords do not match",
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("an existing user's password fields are ignored", async () => {
    await expect(
      acceptInvite(null, form({ ...good, new_password: "x", confirm_password: "y" })),
    ).rejects.toThrow("REDIRECT");
    expect(m.setPassword).not.toHaveBeenCalled();
  });

  it("rejects a bad id or name before any call", async () => {
    for (const bad of [
      { invite_id: "nope", display_name: "Ana" },
      { invite_id: ID, display_name: "   " },
      { invite_id: ID, display_name: "x".repeat(41) },
      { invite_id: ID },
      {},
    ]) {
      expect(await acceptInvite(null, form(bad))).toMatchObject({
        ok: false,
        error: "invalid_input",
      });
    }
    expect(m.invitee).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("signed out is signed_out and calls nothing", async () => {
    m.invitee.mockResolvedValue(null);
    expect(await acceptInvite(null, form(good))).toEqual({ ok: false, error: "signed_out" });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["IV003", "email_mismatch"],
    ["IV001", "invite_unusable"],
    ["IV009", "password_required"],
    ["IV002", "invite_unusable"],
    ["IV004", "invite_unusable"],
    ["IV005", "invite_unusable"],
    ["IV006", "invite_unusable"],
    ["IV007", "invite_unusable"],
    ["IV008", "invite_unusable"],
    ["23503", "invite_unusable"],
    ["42501", "signed_out"],
    ["XX000", "unavailable"],
  ])("maps %s to %s and never returns the database text", async (code, error) => {
    m.rpc.mockResolvedValue({ data: null, error: { code, message: "db text" } });
    const res = await acceptInvite(null, form(good));
    expect(res).toEqual({ ok: false, error });
    expect(JSON.stringify(res)).not.toContain("db text");
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it("a malformed row is not a success", async () => {
    m.rpc.mockResolvedValue({ data: [{ tenant_slug: "x" }], error: null });
    expect(await acceptInvite(null, form(good))).toEqual({ ok: false, error: "unavailable" });
  });

  it("a double submit: the second is refused as unusable and grants nothing more", async () => {
    m.rpc
      .mockResolvedValueOnce({ data: [accepted], error: null })
      .mockResolvedValueOnce({ data: null, error: { code: "IV004", message: "x" } });
    await expect(acceptInvite(null, form(good))).rejects.toThrow("REDIRECT");
    expect(await acceptInvite(null, form(good))).toEqual({ ok: false, error: "invite_unusable" });
  });
});

describe("signOutOfInvite", () => {
  it("signs out locally and returns to the invite", async () => {
    await expect(signOutOfInvite(form({ invite_id: ID }))).rejects.toThrow(
      `REDIRECT:/invite/${ID}`,
    );
    expect(m.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(m.clear).toHaveBeenCalledWith("manage");
  });
  it("goes to / for a bad id, never to a path from the form", async () => {
    await expect(signOutOfInvite(form({ invite_id: "//evil.test" }))).rejects.toThrow("REDIRECT:/");
    expect(m.redirect).toHaveBeenCalledWith("/");
  });
});

describe("acceptInvite rate limit (spec 007 AC 10, 11)", () => {
  it("counts the IP, then does the work", async () => {
    await acceptInvite(null, form(good)).catch(() => undefined);
    expect(rl.take).toHaveBeenCalledWith({ bucket: "invite-accept.ip", value: "198.51.100.7" });
  });

  it("over the limit: RATE_LIMITED before the session, the password and the definer call", async () => {
    const limited = { ok: false, error: { code: "RATE_LIMITED", retryAfterSeconds: 1800 } };
    rl.take.mockResolvedValue(limited);
    expect(await acceptInvite(null, form(good))).toEqual(limited);
    expect(m.invitee).not.toHaveBeenCalled();
    expect(m.setPassword).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("the limiter being down is `unavailable` and nothing else runs (fail closed)", async () => {
    rl.take.mockResolvedValue({ ok: false, error: "unavailable" });
    expect(await acceptInvite(null, form(good))).toEqual({ ok: false, error: "unavailable" });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("a malformed invite is refused before it is counted", async () => {
    await acceptInvite(null, form({ invite_id: "nope", display_name: "Ana" }));
    expect(rl.take).not.toHaveBeenCalled();
  });
});
