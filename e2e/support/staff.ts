import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, type BrowserContext, type Page } from "@playwright/test";
import { MANAGE_LANDING, PASSWORD, emailLogin, unlockManage } from "../helpers";
import { signedIn } from "../pos-support";
import { Cleanup, createConfirmedUser, serviceDb, uniqueId } from "./invites";

/**
 * Support of the staff and access e2e (spec 006a, plan A4). Every test builds a restaurant of its own
 * (`run-<id>`, fixture function `e2e_staff_tenant` in supabase/seed-fixtures.sql) with members that are real Auth
 * users, because these tests change roles, turn people off and fill seats. Removed in afterAll with `Cleanup`.
 */

export type Role = "owner" | "manager" | "host" | "waiter" | "kitchen";
export type MemberSeed = { key: string; role: Role; name: string; active?: boolean };
export type StaffUser = { id: string; email: string; name: string; role: Role };
export type StaffTenant = {
  slug: string;
  name: string;
  id: string;
  tableId: string;
  /** Members by their seed key. */
  user: Record<string, StaffUser>;
};

/** A restaurant on `plan` with these members (users are created through the Auth admin API, password `PASSWORD`). */
export async function createStaffTenant(
  cleanup: Cleanup,
  plan: "menu" | "service" | "full",
  members: MemberSeed[],
  sharedUsers: Record<string, StaffUser> = {},
): Promise<StaffTenant> {
  const id = uniqueId();
  const slug = `run-${id}`;
  cleanup.slugs.push(slug);
  const user: Record<string, StaffUser> = {};
  for (const m of members) {
    const known = sharedUsers[m.key];
    if (known) {
      user[m.key] = { ...known, role: m.role, name: m.name };
      continue;
    }
    const email = `${m.key}-${id}@e2e.test`;
    cleanup.emails.push(email);
    user[m.key] = {
      id: await createConfirmedUser(email, PASSWORD),
      email,
      name: m.name,
      role: m.role,
    };
  }
  const res = await serviceDb().rpc("e2e_staff_tenant", {
    p_slug: slug,
    p_plan: plan,
    p_members: members.map((m) => ({
      user_id: user[m.key]!.id,
      role: m.role,
      display_name: m.name,
      active: m.active ?? true,
    })),
  });
  if (res.error) throw new Error(`e2e_staff_tenant ${slug}: ${res.error.message}`);
  const out = res.data as { tenant_id: string; table_id: string };
  return { slug, name: `Run ${id}`, id: out.tenant_id, tableId: out.table_id, user };
}

/** Sign in on the form and, for an owner or manager, pass the password gate. Lands on `/manage`. */
export async function loginAndUnlock(page: Page, t: StaffTenant, key: string): Promise<void> {
  await emailLogin(page, t.slug, t.user[key]!.email, "path", MANAGE_LANDING);
  await unlockManage(page);
}

/**
 * Load a /manage page and wait until the page's own "stay" request (it slides the token on mount) has answered, so
 * that no late Set-Cookie can overwrite a cookie the test replaces next (see `ageManageToken`).
 */
export async function gotoManage(page: Page, url: string): Promise<void> {
  const stay = page.waitForResponse((r) => r.url().includes("/api/manage/stay"));
  await page.goto(url);
  await stay;
}

export const staffUrl = (t: Pick<StaffTenant, "slug">) => `/r/${t.slug}/manage/staff`;

/** Sign in only (a waiter or host lands on /pos). */
export async function loginPos(page: Page, t: StaffTenant, key: string): Promise<void> {
  await emailLogin(page, t.slug, t.user[key]!.email, "path", new RegExp(`/r/${t.slug}/pos`));
}

/** Sign in on the form as someone who is turned off or removed: the login says so and no session is left. */
export async function loginRefused(
  page: Page,
  t: StaffTenant,
  email: string,
  message = `This account is not staff at ${t.name}.`,
): Promise<void> {
  await emailLogin(page, t.slug, email, "path");
  await expect(page.getByRole("alert").filter({ hasText: message })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/r/${t.slug}/login`));
}

/** The `<li>` of one person on the staff page, found by display name. */
export const memberRow = (page: Page, name: string) =>
  page.getByRole("region", { name: "Team" }).getByRole("listitem").filter({ hasText: name });

/**
 * Open the manage session in the database (ADR 0016) for this client's JWT session and tenant, the way the unlock form
 * does. Every `manage_*` call that is meant to succeed needs one (the gate raises MG017 `reauth_required` otherwise);
 * a role or plan refusal comes first and needs none. Returns the client, so it chains.
 */
export async function openManageSession(
  client: SupabaseClient,
  tenantId: string,
  password: string = PASSWORD,
): Promise<SupabaseClient> {
  const res = await client.rpc("manage_open_session", {
    p_tenant_id: tenantId,
    p_password: password,
  });
  if (res.error) throw new Error(`manage_open_session: ${res.error.message}`);
  if (res.data !== true) throw new Error("manage_open_session: wrong password");
  return client;
}

/** Rows of the team list as the owner or manager RPC sees them (ids the tests need). Opens the session first. */
export async function listMembers(client: SupabaseClient, tenantId: string) {
  await openManageSession(client, tenantId);
  const res = await client.rpc("manage_list_staff", { p_tenant_id: tenantId });
  if (res.error) throw new Error(`manage_list_staff: ${res.error.message}`);
  return res.data as {
    member_id: string;
    user_id: string;
    display_name: string;
    email: string;
    role: string;
    active: boolean;
  }[];
}

export async function memberIdOf(client: SupabaseClient, t: StaffTenant, key: string) {
  const row = (await listMembers(client, t.id)).find((m) => m.user_id === t.user[key]!.id);
  if (!row) throw new Error(`no member ${key} in ${t.slug}`);
  return row.member_id;
}

/** What a refused database call looks like: SQLSTATE, message (the code word) and detail. */
export type Refusal = { code: string; message: string; details: string };

/**
 * Call a function as `client` and return its error (the test expects one). For a `manage_*` function with a tenant
 * the caller first tries to open the manage session, like a user who unlocked: so a rule of the function (role_rule,
 * self, last_owner, limits) is what refuses, not the session gate (MG017). The open fails quietly for someone who
 * is not an active owner or manager of that tenant, and then the function's own 42501 is what comes back. Tests of
 * the gate itself call `client.rpc` directly.
 */
export async function refusal(
  client: SupabaseClient,
  fn: string,
  args: Record<string, unknown>,
): Promise<Refusal> {
  if (fn.startsWith("manage_") && typeof args.p_tenant_id === "string") {
    await client.rpc("manage_open_session", {
      p_tenant_id: args.p_tenant_id,
      p_password: PASSWORD,
    });
  }
  const res = await client.rpc(fn, args);
  expect(res.error, `${fn} should be refused`).not.toBeNull();
  return {
    code: res.error!.code,
    message: res.error!.message,
    details: res.error!.details ?? "",
  };
}

/** `refusal` without opening a session first: for tests of the session gate itself (MG017). */
export async function refusalNoSession(
  client: SupabaseClient,
  fn: string,
  args: Record<string, unknown>,
): Promise<Refusal> {
  const res = await client.rpc(fn, args);
  expect(res.error, `${fn} should be refused`).not.toBeNull();
  return { code: res.error!.code, message: res.error!.message, details: res.error!.details ?? "" };
}

/** A signed-in supabase-js client for a staff user. */
export const clientFor = (u: StaffUser) => signedIn(u.email);

/** Whether this user may join a tenant's private Realtime topic (policy on realtime.messages). */
export async function canJoinTopic(client: SupabaseClient, topic: string): Promise<boolean> {
  const { data } = await client.auth.getSession();
  await client.realtime.setAuth(data.session!.access_token);
  return new Promise<boolean>((resolve) => {
    const channel = client.channel(topic, { config: { private: true } });
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      void client.removeChannel(channel);
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), 10_000);
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        clearTimeout(timer);
        done(true);
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        clearTimeout(timer);
        done(false);
      }
    });
  });
}

// ------------------------------------------------------------------ the manage cookie

export const MANAGE_COOKIE = "hm_manage";

type TokenPayload = {
  sub: string;
  scope: string;
  iat: number;
  last: number;
  tid: string;
  sid: string;
};

export async function manageToken(context: BrowserContext): Promise<string | undefined> {
  return (await context.cookies()).find((c) => c.name === MANAGE_COOKIE)?.value;
}

export function readPayload(token: string): TokenPayload {
  return JSON.parse(Buffer.from(token.split(".")[0] ?? "", "base64url").toString("utf8"));
}

/** The CI secret (the server needs it in production mode). Absent on a bare local run: the callers skip. */
export const reauthSecret = () => process.env.REAUTH_TOKEN_SECRET;

/**
 * Replace the manage cookie with the same token re-signed with other times (the secret is the test value of CI,
 * never a real one): "last used `idleMs` ago" and "first issued `ageMs` ago". How the idle and 8-hour limits are
 * tested without a sleep (and without a test-only server setting that would shorten every other test too).
 */
export async function ageManageToken(
  context: BrowserContext,
  baseURL: string,
  opts: { idleMs?: number; ageMs?: number },
): Promise<void> {
  const secret = reauthSecret();
  if (!secret) throw new Error("REAUTH_TOKEN_SECRET is not set");
  const current = await manageToken(context);
  if (!current) throw new Error("no manage token to age");
  const p = readPayload(current);
  const now = Date.now();
  const aged: TokenPayload = {
    ...p,
    last: now - (opts.idleMs ?? 0),
    iat: now - Math.max(opts.ageMs ?? 0, opts.idleMs ?? 0),
  };
  const body = Buffer.from(JSON.stringify(aged)).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest().toString("base64url");
  await context.addCookies([
    {
      name: MANAGE_COOKIE,
      value: `${body}.${sig}`,
      url: baseURL,
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
}
