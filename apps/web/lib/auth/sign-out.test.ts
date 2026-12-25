import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { signOutEndingManageSessions } from "./sign-out";

function client(rpc: () => Promise<unknown>) {
  const calls: string[] = [];
  return {
    calls,
    supabase: {
      rpc: vi.fn(async (name: string, args: unknown) => {
        calls.push(`rpc:${name}:${JSON.stringify(args)}`);
        return rpc();
      }),
      auth: {
        signOut: vi.fn(async (o: unknown) => {
          calls.push(`signOut:${JSON.stringify(o)}`);
          return { error: null };
        }),
      },
    },
  };
}

describe("signOutEndingManageSessions", () => {
  it("closes this session's manage sessions BEFORE signing out (the JWT is gone after)", async () => {
    const c = client(async () => ({ error: null }));
    await signOutEndingManageSessions(c.supabase as never);
    expect(c.calls).toEqual([
      'rpc:manage_close_my_sessions:{"p_all":false}',
      'signOut:{"scope":"local"}',
    ]);
  });

  it("all: every session of the user, global sign-out", async () => {
    const c = client(async () => ({ error: null }));
    await signOutEndingManageSessions(c.supabase as never, { all: true });
    expect(c.calls).toEqual([
      'rpc:manage_close_my_sessions:{"p_all":true}',
      'signOut:{"scope":"global"}',
    ]);
  });

  it("signs out even when the database call throws or fails", async () => {
    const thrown = client(async () => {
      throw new Error("down");
    });
    await signOutEndingManageSessions(thrown.supabase as never);
    expect(thrown.supabase.auth.signOut).toHaveBeenCalledTimes(1);
    const failed = client(async () => ({ error: { code: "XX000" } }));
    await signOutEndingManageSessions(failed.supabase as never);
    expect(failed.supabase.auth.signOut).toHaveBeenCalledTimes(1);
  });
});
