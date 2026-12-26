import { afterEach, describe, expect, it, vi } from "vitest";
import {
  IDLE_TIMEOUT_MS,
  MAX_AGE_MS,
  idleTimeoutMs,
  LEAVE_GRACE_MS,
  shortenManageToken,
  slideManageToken,
  reauthCookieOptions,
  reauthSecret,
  signReauthToken,
  verifyReauthToken,
} from "./reauth-token-core";

const SECRET = "test-secret-test-secret-test-secret-0123";
const USER = "55555555-5555-4555-8555-555555555555";
const TENANT = "11111111-1111-4111-8111-111111111111";
const SID = "sess-1";
const WHO = { sub: USER, sid: SID, tid: TENANT };
const T0 = 1_800_000_000_000;
const opts = (now: number) => ({ now, secret: SECRET });
const admin = { sub: USER, scope: "admin", sid: SID } as const;

afterEach(() => vi.unstubAllEnvs());

describe("reauth token", () => {
  it("signs and verifies", () => {
    const token = signReauthToken(admin, opts(T0));
    const ok = verifyReauthToken(token, admin, opts(T0 + 1000));
    expect(ok?.payload).toEqual({ sub: USER, scope: "admin", iat: T0, last: T0, sid: SID });
  });

  it("rejects a tampered payload and a tampered signature", () => {
    const [body, sig] = signReauthToken(admin, opts(T0)).split(".") as [string, string];
    const forged = Buffer.from(
      JSON.stringify({ sub: "someone-else", scope: "admin", iat: T0, last: T0 }),
    ).toString("base64url");
    expect(verifyReauthToken(`${forged}.${sig}`, admin, opts(T0))).toBeNull();
    expect(verifyReauthToken(`${body}.${sig.slice(0, -2)}AA`, admin, opts(T0))).toBeNull();
    expect(verifyReauthToken(`${body}.`, admin, opts(T0))).toBeNull();
  });

  it("rejects a token signed with another secret", () => {
    const token = signReauthToken(admin, { now: T0, secret: "x".repeat(40) });
    expect(verifyReauthToken(token, admin, opts(T0))).toBeNull();
  });

  it("rejects garbage", () => {
    for (const bad of [undefined, null, "", "abc", "a.b.c", "x".repeat(2000)]) {
      expect(verifyReauthToken(bad, admin, opts(T0))).toBeNull();
    }
  });

  it("expires after the idle timeout, not before", () => {
    const token = signReauthToken(admin, opts(T0));
    expect(verifyReauthToken(token, admin, opts(T0 + IDLE_TIMEOUT_MS))).not.toBeNull();
    expect(verifyReauthToken(token, admin, opts(T0 + IDLE_TIMEOUT_MS + 1))).toBeNull();
  });

  it("slides: a refreshed token lives another idle period", () => {
    const first = signReauthToken(admin, opts(T0));
    const t1 = T0 + IDLE_TIMEOUT_MS - 1000;
    const refreshed = verifyReauthToken(first, admin, opts(t1))!.refreshed;
    expect(verifyReauthToken(refreshed, admin, opts(t1 + IDLE_TIMEOUT_MS - 1000))).not.toBeNull();
    // the original, not refreshed, would be dead by then
    expect(verifyReauthToken(first, admin, opts(t1 + IDLE_TIMEOUT_MS - 1000))).toBeNull();
  });

  it("keeps iat when sliding, and ends at the absolute maximum age", () => {
    let token = signReauthToken(admin, opts(T0));
    let now = T0;
    while (now - T0 < MAX_AGE_MS) {
      now += IDLE_TIMEOUT_MS - 1000;
      const v = verifyReauthToken(token, admin, opts(now));
      if (now - T0 > MAX_AGE_MS) {
        expect(v).toBeNull();
        return;
      }
      expect(v?.payload.iat).toBe(T0);
      token = v!.refreshed;
    }
    expect(verifyReauthToken(token, admin, opts(T0 + MAX_AGE_MS + 1))).toBeNull();
  });

  it("rejects the wrong scope and the wrong user", () => {
    const token = signReauthToken(admin, opts(T0));
    expect(
      verifyReauthToken(token, { sub: USER, scope: "manage", tid: TENANT, sid: SID }, opts(T0)),
    ).toBeNull();
    expect(
      verifyReauthToken(token, { sub: "other", scope: "admin", sid: SID }, opts(T0)),
    ).toBeNull();
  });

  it("rejects a token from the future", () => {
    const token = signReauthToken(admin, opts(T0 + 60_000));
    expect(verifyReauthToken(token, admin, opts(T0))).toBeNull();
  });
});

describe("admin token session binding (spec 007 AC 14)", () => {
  it("carries the session id and refreshes with it", () => {
    const token = signReauthToken(admin, opts(T0));
    const ok = verifyReauthToken(token, admin, opts(T0 + 1000));
    expect(ok?.payload.sid).toBe(SID);
    expect(verifyReauthToken(ok!.refreshed, admin, opts(T0 + 2000))?.payload.sid).toBe(SID);
  });

  it("is refused for another session: signing out or in again invalidates it", () => {
    const token = signReauthToken(admin, opts(T0));
    expect(verifyReauthToken(token, { ...admin, sid: "sess-2" }, opts(T0))).toBeNull();
  });

  it("is refused when the caller has no session id", () => {
    const token = signReauthToken(admin, opts(T0));
    expect(verifyReauthToken(token, { ...admin, sid: "" }, opts(T0))).toBeNull();
  });

  it("is refused when the token has no session id (a token from before the binding)", () => {
    const old = signReauthToken({ ...admin, sid: undefined as unknown as string }, opts(T0));
    expect(verifyReauthToken(old, admin, opts(T0))).toBeNull();
    expect(verifyReauthToken(old, { ...admin, sid: "" }, opts(T0))).toBeNull();
  });
});

describe("reauthSecret", () => {
  it("throws clearly when missing in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("REAUTH_TOKEN_SECRET", "");
    expect(() => reauthSecret()).toThrow(/REAUTH_TOKEN_SECRET must be set/);
  });
  it("throws when shorter than 32 bytes, in any environment", () => {
    vi.stubEnv("REAUTH_TOKEN_SECRET", "short");
    expect(() => reauthSecret()).toThrow(/at least 32 bytes/);
  });
  it("uses the configured secret, and a development fallback outside production", () => {
    vi.stubEnv("REAUTH_TOKEN_SECRET", SECRET);
    expect(reauthSecret()).toBe(SECRET);
    vi.stubEnv("REAUTH_TOKEN_SECRET", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(reauthSecret().length).toBeGreaterThanOrEqual(32);
  });
});

describe("reauthCookieOptions", () => {
  it("is httpOnly, lax, scoped to /admin, idle-length, secure only in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(reauthCookieOptions("admin")).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/admin",
      maxAge: 600,
    });
    vi.stubEnv("NODE_ENV", "development");
    expect(reauthCookieOptions("admin").secure).toBe(false);
  });
});

describe("manage token (spec 006 AC 2, plan U1)", () => {
  const OTHER_TENANT = "22222222-2222-4222-8222-222222222222";
  const manage = { sub: USER, scope: "manage", tid: TENANT, sid: SID } as const;

  it("carries the user and tenant ids and the scope", () => {
    const token = signReauthToken(manage, opts(T0));
    expect(verifyReauthToken(token, manage, opts(T0 + 1000))?.payload).toEqual({
      sub: USER,
      scope: "manage",
      tid: TENANT,
      sid: SID,
      iat: T0,
      last: T0,
    });
  });

  it("is refused for another tenant, even for the same user (route tenant wins)", () => {
    const token = signReauthToken(manage, opts(T0));
    expect(verifyReauthToken(token, { ...manage, tid: OTHER_TENANT }, opts(T0))).toBeNull();
  });

  it("is refused for another user", () => {
    const token = signReauthToken(manage, opts(T0));
    expect(verifyReauthToken(token, { ...manage, sub: "someone-else" }, opts(T0))).toBeNull();
  });

  it("fails closed when the expected tenant is empty", () => {
    const token = signReauthToken({ ...manage, tid: "" }, opts(T0));
    expect(verifyReauthToken(token, { ...manage, tid: "" }, opts(T0))).toBeNull();
  });

  it("is bound to the Supabase session: another or empty session id never verifies", () => {
    const token = signReauthToken(manage, opts(T0));
    expect(verifyReauthToken(token, manage, opts(T0))).not.toBeNull();
    expect(verifyReauthToken(token, { ...manage, sid: "sess-2" }, opts(T0))).toBeNull();
    expect(verifyReauthToken(token, { ...manage, sid: "" }, opts(T0))).toBeNull();
    const noSid = signReauthToken({ ...manage, sid: undefined as unknown as string }, opts(T0));
    expect(verifyReauthToken(noSid, { ...manage, sid: "" }, opts(T0))).toBeNull();
    expect(verifyReauthToken(noSid, manage, opts(T0))).toBeNull();
  });

  it("sets the manage cookie SameSite=Strict (admin stays lax)", () => {
    expect(reauthCookieOptions("manage").sameSite).toBe("strict");
    expect(reauthCookieOptions("admin").sameSite).toBe("lax");
  });

  it("rejects a manage token without a tid and an edited tid", () => {
    const body = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const [, sig] = signReauthToken(manage, opts(T0)).split(".") as [string, string];
    const noTid = body({ sub: USER, scope: "manage", iat: T0, last: T0 });
    const swapped = body({ sub: USER, scope: "manage", tid: OTHER_TENANT, iat: T0, last: T0 });
    expect(verifyReauthToken(`${noTid}.${sig}`, manage, opts(T0))).toBeNull();
    expect(
      verifyReauthToken(`${swapped}.${sig}`, { ...manage, tid: OTHER_TENANT }, opts(T0)),
    ).toBeNull();
  });

  it("an admin token is not a manage token, and a manage token is not an admin one", () => {
    const adminToken = signReauthToken(admin, opts(T0));
    const manageToken = signReauthToken(manage, opts(T0));
    expect(verifyReauthToken(adminToken, manage, opts(T0))).toBeNull();
    expect(verifyReauthToken(manageToken, admin, opts(T0))).toBeNull();
  });

  it("idles out after 10 minutes and slides on use", () => {
    const token = signReauthToken(manage, opts(T0));
    expect(verifyReauthToken(token, manage, opts(T0 + IDLE_TIMEOUT_MS))).not.toBeNull();
    expect(verifyReauthToken(token, manage, opts(T0 + IDLE_TIMEOUT_MS + 1))).toBeNull();
    const t1 = T0 + IDLE_TIMEOUT_MS - 1000;
    const refreshed = verifyReauthToken(token, manage, opts(t1))!.refreshed;
    expect(verifyReauthToken(refreshed, manage, opts(t1 + IDLE_TIMEOUT_MS - 1000))).not.toBeNull();
  });

  it("keeps tid and iat when it slides, and ends 8 hours after issue whatever the activity", () => {
    let token = signReauthToken(manage, opts(T0));
    let now = T0;
    while (now + 5 * 60_000 <= T0 + MAX_AGE_MS) {
      now += 5 * 60_000;
      const v = verifyReauthToken(token, manage, opts(now));
      expect(v).not.toBeNull();
      expect(v!.payload.tid).toBe(TENANT);
      expect(v!.payload.iat).toBe(T0);
      token = v!.refreshed;
    }
    expect(verifyReauthToken(token, manage, opts(T0 + MAX_AGE_MS + 1))).toBeNull();
  });

  it("is httpOnly, strict, path / and idle-length", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(reauthCookieOptions("manage")).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      path: "/",
      maxAge: 600,
    });
  });
});

describe("idleTimeoutMs", () => {
  it("honours MANAGE_IDLE_MS_FOR_TESTS only under CI or NODE_ENV=test, for manage only", () => {
    vi.stubEnv("MANAGE_IDLE_MS_FOR_TESTS", "2000");
    vi.stubEnv("CI", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(idleTimeoutMs("manage")).toBe(IDLE_TIMEOUT_MS);
    vi.stubEnv("CI", "true");
    expect(idleTimeoutMs("manage")).toBe(2000);
    expect(idleTimeoutMs("admin")).toBe(IDLE_TIMEOUT_MS);
    vi.stubEnv("CI", "");
    vi.stubEnv("NODE_ENV", "test");
    expect(idleTimeoutMs("manage")).toBe(2000);
  });

  it("is ignored on Vercel production and for junk values", () => {
    vi.stubEnv("CI", "true");
    vi.stubEnv("MANAGE_IDLE_MS_FOR_TESTS", "2000");
    vi.stubEnv("VERCEL_ENV", "production");
    expect(idleTimeoutMs("manage")).toBe(IDLE_TIMEOUT_MS);
    vi.stubEnv("VERCEL_ENV", "");
    for (const junk of ["", "abc", "-5", "0"]) {
      vi.stubEnv("MANAGE_IDLE_MS_FOR_TESTS", junk);
      expect(idleTimeoutMs("manage")).toBe(IDLE_TIMEOUT_MS);
    }
  });

  it("shortens the verification window too", () => {
    vi.stubEnv("CI", "true");
    vi.stubEnv("MANAGE_IDLE_MS_FOR_TESTS", "2000");
    const manage = { sub: USER, scope: "manage", tid: TENANT, sid: SID } as const;
    const token = signReauthToken(manage, opts(T0));
    expect(verifyReauthToken(token, manage, opts(T0 + 2001))).toBeNull();
    expect(verifyReauthToken(token, manage, opts(T0 + 2000))).not.toBeNull();
  });
});

describe("shortenManageToken", () => {
  const manage = { sub: USER, scope: "manage", tid: TENANT, sid: SID } as const;

  it("keeps the user, tenant and issue time, and lets it idle out after the grace", () => {
    const token = signReauthToken(manage, opts(T0));
    const short = shortenManageToken(token, opts(T0 + 60_000))!;
    const v = verifyReauthToken(short, manage, opts(T0 + 60_000 + 10_000));
    expect(v?.payload).toMatchObject({ sub: USER, tid: TENANT, iat: T0 });
    expect(verifyReauthToken(short, manage, opts(T0 + 60_000 + LEAVE_GRACE_MS + 1_000))).toBeNull();
  });

  it("returns null for admin tokens, tampering, expiry and junk", () => {
    expect(shortenManageToken(signReauthToken(admin, opts(T0)), opts(T0))).toBeNull();
    const [body, sig] = signReauthToken(manage, opts(T0)).split(".") as [string, string];
    expect(shortenManageToken(`${body}.${sig.slice(0, -2)}AA`, opts(T0))).toBeNull();
    expect(
      shortenManageToken(signReauthToken(manage, opts(T0)), opts(T0 + IDLE_TIMEOUT_MS + 1)),
    ).toBeNull();
    for (const bad of [undefined, null, "", "x", "a.b.c"])
      expect(shortenManageToken(bad, opts(T0))).toBeNull();
  });
});

describe("slideManageToken", () => {
  const manage = { sub: USER, scope: "manage", tid: TENANT, sid: SID } as const;

  it("undoes a shorten and keeps iat", () => {
    const short = shortenManageToken(signReauthToken(manage, opts(T0)), opts(T0 + 60_000))!;
    const slid = slideManageToken(short, WHO, opts(T0 + 61_000))!;
    const v = verifyReauthToken(slid, manage, opts(T0 + 61_000 + IDLE_TIMEOUT_MS - 1_000));
    expect(v?.payload).toMatchObject({ iat: T0, tid: TENANT });
  });

  it("cannot revive a lapsed token, an admin token or junk", () => {
    const short = shortenManageToken(signReauthToken(manage, opts(T0)), opts(T0))!;
    expect(slideManageToken(short, WHO, opts(T0 + LEAVE_GRACE_MS + 1_000))).toBeNull();
    expect(slideManageToken(signReauthToken(admin, opts(T0)), WHO, opts(T0))).toBeNull();
    expect(slideManageToken("junk", WHO, opts(T0))).toBeNull();
    expect(slideManageToken(null, WHO, opts(T0))).toBeNull();
  });

  it("only the user, session and tenant it was issued to can slide it", () => {
    const token = signReauthToken(manage, opts(T0));
    expect(slideManageToken(token, { ...WHO, sub: "someone-else" }, opts(T0))).toBeNull();
    expect(slideManageToken(token, { ...WHO, sid: "sess-2" }, opts(T0))).toBeNull();
    expect(
      slideManageToken(token, { ...WHO, tid: "22222222-2222-4222-8222-222222222222" }, opts(T0)),
    ).toBeNull();
    expect(slideManageToken(token, { ...WHO, tid: "" }, opts(T0))).toBeNull();
    expect(slideManageToken(token, WHO, opts(T0))).not.toBeNull();
  });

  it("keeps the session id through shorten and slide", () => {
    const short = shortenManageToken(signReauthToken(manage, opts(T0)), opts(T0 + 1_000))!;
    expect(verifyReauthToken(short, manage, opts(T0 + 1_000))?.payload.sid).toBe(SID);
    expect(verifyReauthToken(short, { ...manage, sid: "sess-2" }, opts(T0 + 1_000))).toBeNull();
  });

  it("respects the 8-hour cap", () => {
    expect(
      slideManageToken(signReauthToken(manage, opts(T0)), WHO, opts(T0 + MAX_AGE_MS + 1)),
    ).toBeNull();
  });
});
