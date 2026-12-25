import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  after: vi.fn(),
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
  it("makes the (detached) client before after() is scheduled", async () => {
    const order: string[] = [];
    m.createClient.mockImplementation(async () => {
      order.push("client");
      return { rpc: m.rpc };
    });
    m.after.mockImplementation(() => order.push("after"));
    await touchMemberSeen(TENANT);
    expect(order).toEqual(["client", "after"]);
  });

  it("schedules the call after the response and does not run it inline", async () => {
    await touchMemberSeen(TENANT);
    expect(m.after).toHaveBeenCalledTimes(1);
    expect(m.rpc).not.toHaveBeenCalled();
    await m.after.mock.calls[0]![0]();
    expect(m.rpc).toHaveBeenCalledWith("touch_member_seen", { p_tenant_id: TENANT });
  });

  it("swallows a failing call and a failing client", async () => {
    m.rpc.mockRejectedValue(new Error("boom"));
    await touchMemberSeen(TENANT);
    await expect(m.after.mock.calls[0]![0]()).resolves.toBeUndefined();
    m.createClient.mockRejectedValue(new Error("no cookies"));
    await expect(touchMemberSeen(TENANT)).resolves.toBeUndefined();
  });
});
