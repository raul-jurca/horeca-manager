import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  after: vi.fn(() => {
    throw new Error(
      "after() must not be used: it flips the shared request store to the after phase",
    );
  }),
  rpc: vi.fn(),
  createClient: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/supabase/server", () => ({ createAfterResponseClient: m.createClient }));

import { touchMemberSeen } from "./touch-seen";

const TENANT = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  m.createClient.mockResolvedValue({ rpc: m.rpc });
  m.rpc.mockResolvedValue({ error: null });
});

describe("touchMemberSeen", () => {
  it("never calls after(): its call would break cookies() reads of the page rendered later", async () => {
    await touchMemberSeen(TENANT);
    expect(m.after).not.toHaveBeenCalled();
  });

  it("starts the call with the snapshot client and does not wait for it", async () => {
    let finish!: () => void;
    m.rpc.mockReturnValue(new Promise<void>((r) => (finish = r)));
    await expect(touchMemberSeen(TENANT)).resolves.toBeUndefined();
    expect(m.rpc).toHaveBeenCalledWith("touch_member_seen", { p_tenant_id: TENANT });
    finish();
  });

  it("swallows a failing call, a throwing call and a failing client", async () => {
    m.rpc.mockRejectedValue(new Error("boom"));
    await expect(touchMemberSeen(TENANT)).resolves.toBeUndefined();
    m.rpc.mockImplementation(() => {
      throw new Error("sync boom");
    });
    await expect(touchMemberSeen(TENANT)).resolves.toBeUndefined();
    m.createClient.mockRejectedValue(new Error("no cookies"));
    await expect(touchMemberSeen(TENANT)).resolves.toBeUndefined();
  });
});
