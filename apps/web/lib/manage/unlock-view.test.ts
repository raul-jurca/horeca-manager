import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ checkManageAccess: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/require-manage", () => ({ checkManageAccess: m.checkManageAccess }));

import { loadManageUnlockView } from "./unlock-view";

const access = (is_demo: boolean) => ({
  ok: true,
  supabase: {},
  data: {
    tenant: { id: "t", slug: is_demo ? "demo" : "bistro", name: "R", is_demo },
    user: { id: "u", email: "m@x.test" },
  },
});

beforeEach(() => vi.clearAllMocks());

describe("loadManageUnlockView", () => {
  it("shows the demo password on an is_demo tenant only", async () => {
    m.checkManageAccess.mockResolvedValue(access(true));
    const demo = await loadManageUnlockView("demo", undefined);
    expect(demo.ok && demo.data.demoPassword).toBe("Password@123!");
    m.checkManageAccess.mockResolvedValue(access(false));
    const real = await loadManageUnlockView("bistro", undefined);
    expect(real.ok && real.data.demoPassword).toBeNull();
  });

  it("never carries a password for a normal tenant anywhere in the view", async () => {
    m.checkManageAccess.mockResolvedValue(access(false));
    const res = await loadManageUnlockView("bistro", "/manage/qr");
    expect(JSON.stringify(res)).not.toMatch(/Password@/);
  });

  it("returns the session's email and a sanitised next", async () => {
    m.checkManageAccess.mockResolvedValue(access(false));
    const ok = await loadManageUnlockView("bistro", "/manage/qr");
    expect(ok).toMatchObject({ ok: true, data: { email: "m@x.test", next: "/manage/qr" } });
    const bad = await loadManageUnlockView("bistro", "//evil.com");
    expect(bad.ok && bad.data.next).toBeNull();
  });

  it("passes a failed access check through, with no password", async () => {
    m.checkManageAccess.mockResolvedValue({ ok: false, error: "forbidden" });
    expect(await loadManageUnlockView("demo", undefined)).toEqual({
      ok: false,
      error: "forbidden",
    });
  });
});
