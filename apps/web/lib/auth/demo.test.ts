import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { DEMO_ROLES } from "@repo/shared";

vi.mock("server-only", () => ({}));

import {
  assertNotDemoAccount,
  DemoAccountLockedError,
  demoCredentials,
  guardDemoAccount,
  isDemoTenant,
} from "./demo";

describe("isDemoTenant", () => {
  it("reads the tenant flag", () => {
    expect(isDemoTenant({ is_demo: false })).toBe(false);
    expect(isDemoTenant({ is_demo: true })).toBe(true);
  });

  it("is false for anything that is not exactly true", () => {
    expect(isDemoTenant({} as never)).toBe(false);
    expect(isDemoTenant({ is_demo: "true" } as never)).toBe(false);
    expect(isDemoTenant({ is_demo: null } as never)).toBe(false);
  });
});

describe("demoCredentials", () => {
  it("names the account <role>@<tenant>.demo with the public demo password", () => {
    expect(demoCredentials({ tenant: "bistro", role: "kitchen" })).toEqual({
      email: "kitchen@bistro.demo",
      password: "Password@123!",
    });
  });
});

describe("assertNotDemoAccount", () => {
  it("throws a DemoAccountLockedError on the demo tenant", () => {
    expect(() => assertNotDemoAccount({ is_demo: true })).toThrow(DemoAccountLockedError);
    try {
      assertNotDemoAccount({ is_demo: true });
    } catch (e) {
      expect((e as DemoAccountLockedError).code).toBe("demo_account_locked");
    }
  });

  it("lets a real tenant's members through", () => {
    expect(() => assertNotDemoAccount({ is_demo: false })).not.toThrow();
  });

  it("guardDemoAccount returns the failed result, or null for a real tenant", () => {
    expect(guardDemoAccount({ is_demo: true })).toEqual({
      ok: false,
      error: "demo_account_locked",
    });
    expect(guardDemoAccount({ is_demo: false })).toBeNull();
  });
});

describe("the demo roles", () => {
  it("each one-click role has a seeded account in the demo seed", () => {
    const sql = readFileSync(
      new URL(
        "../../../../supabase/migrations/20261228000000_demo_seed_sample_floor.sql",
        import.meta.url,
      ),
      "utf8",
    );
    for (const role of DEMO_ROLES) expect(sql).toContain(`'${role}@bistro.demo'`);
  });
});

describe("demoPasswordFor (spec 006 Q-T)", () => {
  it("gives the demo password on the demo tenant and nothing anywhere else", async () => {
    const { demoPasswordFor } = await import("./demo");
    expect(demoPasswordFor({ is_demo: true })).toBe("Password@123!");
    expect(demoPasswordFor({ is_demo: false })).toBeNull();
  });
});
