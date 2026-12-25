import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  cookies: vi.fn(),
  getAll: vi.fn(),
  set: vi.fn(),
  create: vi.fn(),
  /** True while "inside after()": Next throws for cookies() and for the store it returned. */
  inAfter: false,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: m.cookies }));
vi.mock("@supabase/ssr", () => ({ createServerClient: m.create }));
vi.mock("./env", () => ({ supabaseEnv: () => ({ url: "http://db", anonKey: "anon" }) }));

import { createClient, createAfterResponseClient } from "./server";

const guard = () => {
  if (m.inAfter) throw new Error("Route used cookies() inside after() while rendering");
};

beforeEach(() => {
  vi.clearAllMocks();
  m.inAfter = false;
  m.getAll.mockImplementation(() => {
    guard();
    return [{ name: "sb", value: "1" }];
  });
  m.set.mockImplementation(guard);
  m.cookies.mockImplementation(async () => {
    guard();
    return { getAll: m.getAll, set: m.set };
  });
  m.create.mockReturnValue({});
});

describe("createAfterResponseClient (for after())", () => {
  it("reads cookies() once, up front, and serves that snapshot later without touching cookies() or the store", async () => {
    await createAfterResponseClient();
    expect(m.cookies).toHaveBeenCalledTimes(1);
    const adapter = m.create.mock.calls[0]![2].cookies;

    m.inAfter = true; // the callback runs: any cookies() or store use now throws
    expect(adapter.getAll()).toEqual([{ name: "sb", value: "1" }]);
    expect(() => adapter.setAll([{ name: "sb", value: "2", options: {} }])).not.toThrow();
    expect(m.cookies).toHaveBeenCalledTimes(1);
    expect(m.set).not.toHaveBeenCalled();
  });

  it("the ordinary client reads the store on every call, which is why it cannot be used inside after()", async () => {
    await createClient();
    const adapter = m.create.mock.calls[0]![2].cookies;
    m.inAfter = true;
    expect(() => adapter.getAll()).toThrow("inside after()");
  });
});
