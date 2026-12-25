import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { currentInvitee, loadMyOpenInvites } from "./load";

const ID = "0b9f2c1e-4d3a-4f5b-8c7d-1e2f3a4b5c6d";
const now = Math.floor(Date.now() / 1000);

function client(over: { user?: unknown; amr?: unknown; rows?: unknown; error?: unknown }) {
  return {
    auth: {
      getUser: async () => ({ data: { user: over.user ?? null } }),
      getClaims: async () => ({ data: { claims: { amr: over.amr } } }),
    },
    rpc: async () => ({ data: over.rows ?? null, error: over.error ?? null }),
  } as never;
}
const otp = [{ method: "otp", timestamp: now - 10 }];

describe("currentInvitee", () => {
  it("is null when signed out", async () => {
    expect(await currentInvitee(client({}))).toBeNull();
  });
  it("a fresh one-time-link session of an invited user is a new invitee", async () => {
    const user = { id: "u", email: "o@x.test", invited_at: "2027-01-01T00:00:00Z" };
    expect(await currentInvitee(client({ user, amr: otp }))).toEqual({
      userId: "u",
      email: "o@x.test",
      newInvitee: true,
    });
  });
  it("a password session, an old link session, or a user never invited is not", async () => {
    const invited = { id: "u", email: "o@x.test", invited_at: "2027-01-01T00:00:00Z" };
    const plain = { id: "u", email: "o@x.test" };
    const pw = [{ method: "password", timestamp: now - 10 }];
    const old = [{ method: "otp", timestamp: now - 4 * 3600 }];
    expect((await currentInvitee(client({ user: invited, amr: pw })))?.newInvitee).toBe(false);
    expect((await currentInvitee(client({ user: invited, amr: old })))?.newInvitee).toBe(false);
    expect((await currentInvitee(client({ user: plain, amr: otp })))?.newInvitee).toBe(false);
  });
});

describe("loadMyOpenInvites", () => {
  it("returns the validated rows", async () => {
    const rows = [
      {
        id: ID,
        tenant_name: "Run",
        tenant_slug: "run-xyz",
        expires_at: "2027-01-08T00:00:00+00:00",
      },
    ];
    expect(await loadMyOpenInvites(client({ rows }))).toEqual(rows);
  });
  it("is null on a database error or a malformed row, never an empty list", async () => {
    expect(await loadMyOpenInvites(client({ error: { code: "x" } }))).toBeNull();
    expect(await loadMyOpenInvites(client({ rows: [{ id: "x" }] }))).toBeNull();
  });
});
