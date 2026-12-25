import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const USER = "55555555-5555-4555-8555-555555555555";
const OTHER = "66666666-6666-4666-8666-666666666666";

const m = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: () => ({ rpc: m.rpc }) }));

import type { AdminContext } from "@/lib/auth/admin-types";
import { adminRpc } from "./admin-rpc";

// Tests may build the brand by hand; production code cannot.
const ctxOf = (userId: string) => ({ userId, email: "admin@platform.test" }) as AdminContext;

beforeEach(() => {
  vi.clearAllMocks();
  m.rpc.mockResolvedValue({ data: [], error: null });
});

describe("adminRpc", () => {
  it("adds the admin's id from the context and calls the service client", async () => {
    const ctx = ctxOf(USER);
    await adminRpc(ctx, "admin_list_invites", { p_tenant_id: "t" });
    expect(m.rpc).toHaveBeenCalledWith("admin_list_invites", {
      p_tenant_id: "t",
      p_admin_user_id: USER,
    });
  });

  it("overrides an admin id smuggled into the arguments", async () => {
    const smuggled = { p_tenant_id: "t", p_admin_user_id: OTHER } as never;
    await adminRpc(ctxOf(USER), "admin_list_invites", smuggled);
    expect(m.rpc).toHaveBeenCalledWith("admin_list_invites", {
      p_tenant_id: "t",
      p_admin_user_id: USER,
    });
  });

  it("returns the database result untouched", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    const res = await adminRpc(ctxOf(USER), "admin_plan_usage", {
      p_tenant_id: "t",
    });
    expect(res.error?.code).toBe("42501");
  });
});

/** Every non-test source file of the app (not node_modules, not the generated .next). */
function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".next") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

describe("admin functions are called through adminRpc only (spec 010 AC 11)", () => {
  const root = join(__dirname, "..", "..");
  const allowed = join("lib", "admin", "admin-rpc.ts");
  // `.rpc("admin_x"`, `.rpc('admin_x'`, `.rpc(\n "admin_x"`, and the same for set_tenant_currency.
  const direct = /\.rpc\(\s*["'`](?:admin_|set_tenant_currency)/;

  it("no app file but admin-rpc.ts names an admin function in an rpc call", () => {
    const offenders = sources(root)
      .map((f) => relative(root, f).split(sep).join("/"))
      .filter((f) => f !== allowed.split(sep).join("/"))
      .filter((f) => direct.test(readFileSync(join(root, f), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("the pattern does catch a direct call", () => {
    expect(direct.test('await supabase.rpc("admin_create_tenant", {})')).toBe(true);
    expect(direct.test("supabase.rpc(\n  'set_tenant_currency',")).toBe(true);
    expect(direct.test('supabase.rpc("is_platform_admin")')).toBe(false);
  });
});
