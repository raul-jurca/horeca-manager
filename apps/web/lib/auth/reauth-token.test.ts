import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ jar: new Map<string, string>(), readOnly: false }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (store.jar.has(name) ? { value: store.jar.get(name)! } : undefined),
    set: (name: string, value: string) => {
      if (store.readOnly) throw new Error("Cookies can only be modified in a Server Action");
      if (value === "") store.jar.delete(name);
      else store.jar.set(name, value);
    },
  }),
}));

import { REAUTH_COOKIES } from "./reauth-token-core";
import {
  clearReauthToken,
  hasValidManageToken,
  issueManageToken,
  verifyAndSlideManageToken,
} from "./reauth-token";

const USER = "55555555-5555-4555-8555-555555555555";
const TENANT = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const SID = "sess-1";
const NAME = REAUTH_COOKIES.manage.name;

beforeEach(() => {
  store.jar.clear();
  store.readOnly = false;
});

describe("manage token cookie helpers", () => {
  it("issue then check: valid for the same user and tenant only", async () => {
    await issueManageToken(USER, TENANT, SID);
    expect(await hasValidManageToken(USER, TENANT, SID)).toBe(true);
    expect(await hasValidManageToken(USER, OTHER, SID)).toBe(false);
    expect(await hasValidManageToken("someone-else", TENANT, SID)).toBe(false);
  });

  it("verifyAndSlideManageToken slides the cookie for a valid token", async () => {
    await issueManageToken(USER, TENANT, SID);
    const before = store.jar.get(NAME);
    await new Promise((r) => setTimeout(r, 5));
    expect(await verifyAndSlideManageToken(USER, TENANT, SID)).toBe(true);
    expect(store.jar.get(NAME)).not.toBe(before);
    expect(await hasValidManageToken(USER, TENANT, SID)).toBe(true);
  });

  it("verifyAndSlideManageToken refuses, and writes nothing, for another tenant or no cookie", async () => {
    expect(await verifyAndSlideManageToken(USER, TENANT, SID)).toBe(false);
    await issueManageToken(USER, TENANT, SID);
    const before = store.jar.get(NAME);
    expect(await verifyAndSlideManageToken(USER, OTHER, SID)).toBe(false);
    expect(store.jar.get(NAME)).toBe(before);
  });

  it("an action that slides and then closes ends with the token cleared (Close now wins)", async () => {
    await issueManageToken(USER, TENANT, SID);
    await verifyAndSlideManageToken(USER, TENANT, SID);
    await clearReauthToken("manage");
    expect(store.jar.has(NAME)).toBe(false);
    expect(await hasValidManageToken(USER, TENANT, SID)).toBe(false);
  });

  it("verifyAndSlideManageToken still answers true in a read-only cookie context", async () => {
    await issueManageToken(USER, TENANT, SID);
    store.readOnly = true;
    expect(await verifyAndSlideManageToken(USER, TENANT, SID)).toBe(true);
  });
});
