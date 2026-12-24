import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  assertNotDemoAccount,
  DemoAccountLockedError,
  demoCredentials,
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
});
