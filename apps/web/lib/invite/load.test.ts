import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { currentInvitee, loadMyOpenInvites } from "./load";

const ID = "0b9f2c1e-4d3a-4f5b-8c7d-1e2f3a4b5c6d";

function client(over: {
  user?: unknown;
  has?: unknown;
  hasError?: unknown;
  rows?: unknown;
  error?: unknown;
}) {
  return {
    auth: { getUser: async () => ({ data: { user: over.user ?? null } }) },
    rpc: async (name: string) =>
      name === "my_has_password"
        ? { data: over.has ?? null, error: over.hasError ?? null }
        : { data: over.rows ?? null, error: over.error ?? null },
  } as never;
}
const user = { id: "u", email: "o@x.test" };

describe("currentInvitee", () => {
  it("is null when signed out", async () => {
    expect(await currentInvitee(client({}))).toBeNull();
  });
  it("needs a password exactly when my_has_password() is false", async () => {
    expect(await currentInvitee(client({ user, has: false }))).toEqual({
      userId: "u",
      email: "o@x.test",
      needsPassword: true,
    });
    expect((await currentInvitee(client({ user, has: true })))?.needsPassword).toBe(false);
  });
  it("never guesses when the check fails", async () => {
    await expect(currentInvitee(client({ user, hasError: { code: "x" } }))).rejects.toThrow();
    await expect(currentInvitee(client({ user, has: null }))).rejects.toThrow();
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
