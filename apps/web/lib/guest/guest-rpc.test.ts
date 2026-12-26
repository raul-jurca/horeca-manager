import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: () => ({ rpc: m.rpc }) }));

import { GUEST_WRITE_FUNCTIONS, guestRpc, type GuestWriteName } from "./guest-rpc";

beforeEach(() => {
  vi.clearAllMocks();
  m.rpc.mockResolvedValue({ data: "left", error: null });
});

describe("guestRpc", () => {
  it("accepts exactly the seven guest write functions", () => {
    expect([...GUEST_WRITE_FUNCTIONS].sort()).toEqual([
      "guest_request_cancel",
      "guest_request_create",
      "queue_join",
      "queue_leave",
      "queue_subscribe_push",
      "reservation_cancel_guest",
      "reservation_create_guest",
    ]);
    // the type is the same seven names (an eighth in the union would fail to compile here)
    const all: Record<GuestWriteName, true> = {
      guest_request_cancel: true,
      guest_request_create: true,
      queue_join: true,
      queue_leave: true,
      queue_subscribe_push: true,
      reservation_cancel_guest: true,
      reservation_create_guest: true,
    };
    expect(Object.keys(all).sort()).toEqual([...GUEST_WRITE_FUNCTIONS].sort());
  });

  it("calls the service client with the name and the arguments, unchanged", async () => {
    const res = await guestRpc("queue_leave", { p_slug: "bistro", p_token: "t" });
    expect(m.rpc).toHaveBeenCalledWith("queue_leave", { p_slug: "bistro", p_token: "t" });
    expect(res).toEqual({ data: "left", error: null });
  });

  it("rejects any other function name at compile time", () => {
    // @ts-expect-error rate_limit_take is not a guest write function
    void (() => guestRpc("rate_limit_take", {}));
    // @ts-expect-error neither is a staff function
    void (() => guestRpc("queue_call", {}));
  });

  it("refuses any other name at run time too", () => {
    expect(() => guestRpc("rate_limit_take" as never, {} as never)).toThrow(/not a guest write/);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("is a server-only module that builds no client of its own", () => {
    const src = readFileSync(new URL("./guest-rpc.ts", import.meta.url), "utf8");
    expect(src).toMatch(/^import "server-only";/m);
    expect(src).toContain('from "@/lib/supabase/service"');
    expect(src).not.toMatch(/@supabase\/supabase-js|createClient\(/);
  });
});
