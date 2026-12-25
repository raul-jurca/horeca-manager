import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import {
  IDLE_TIMEOUT_MS,
  REAUTH_COOKIES,
  shortenManageToken,
  signReauthToken,
  verifyReauthToken,
} from "@/lib/auth/reauth-token-core";
import { POST } from "./route";

const USER = "55555555-5555-4555-8555-555555555555";
const TENANT = "11111111-1111-4111-8111-111111111111";
const NAME = REAUTH_COOKIES.manage.name;
const manage = { sub: USER, scope: "manage", tid: TENANT } as const;

const call = (headers: Record<string, string>, token?: string) =>
  POST(
    new NextRequest("http://localhost:3113/api/manage/stay", {
      method: "POST",
      headers: {
        host: "localhost:3113",
        ...(token ? { cookie: `${NAME}=${token}` } : {}),
        ...headers,
      },
    }),
  );
const SAME: Record<string, string> = { "sec-fetch-site": "same-origin" };

describe("POST /api/manage/stay", () => {
  it("slides a token the pagehide beacon shortened back to the full idle window", async () => {
    const shortened = shortenManageToken(signReauthToken(manage))!;
    const res = await call(SAME, shortened);
    expect(res.status).toBe(204);
    const slid = res.cookies.get(NAME)!.value;
    // 5 minutes later it is still valid, which the shortened one is not.
    const later = Date.now() + 5 * 60_000;
    expect(verifyReauthToken(shortened, manage, { now: later })).toBeNull();
    expect(verifyReauthToken(slid, manage, { now: later })).not.toBeNull();
  });

  it("keeps the issue time, so the 8-hour cap still holds", async () => {
    const iat = Date.now() - 60_000;
    const res = await call(SAME, signReauthToken(manage, { now: iat }));
    const v = verifyReauthToken(res.cookies.get(NAME)!.value, manage);
    expect(v?.payload.iat).toBe(iat);
  });

  it("cannot revive a lapsed or invalid token", async () => {
    const lapsed = signReauthToken(manage, { now: Date.now() - IDLE_TIMEOUT_MS - 1000 });
    for (const t of [undefined, "junk", lapsed, signReauthToken({ sub: USER, scope: "admin" })]) {
      const res = await call(SAME, t);
      expect(res.status).toBe(204);
      expect(res.cookies.get(NAME)).toBeUndefined();
    }
  });

  it("refuses cross-site and header-less callers", async () => {
    const token = signReauthToken(manage);
    const bad: Record<string, string>[] = [
      { "sec-fetch-site": "cross-site" },
      { origin: "https://evil.test" },
      {},
    ];
    for (const h of bad) {
      const res = await call(h, token);
      expect(res.status).toBe(403);
      expect(res.cookies.get(NAME)).toBeUndefined();
    }
  });
});
