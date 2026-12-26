import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, type Locator, type Page } from "@playwright/test";
import { PASSWORD } from "./helpers";
import { cleanTables, localSupabaseUrl } from "./pos-support";

// Helpers of the queue e2e (spec 005, plan Q6). The tests never depend on the time of day: they run on the fixture
// restaurant `e2e-queue`, which is open around the clock (supabase/seed-fixtures.sql), and on the two groups of
// barul-vechi only to read them. Every group a test creates is named "E2E-<something>" (one word, so the first-word
// rule of the entrance screen is visible), which is what the cleanup deletes. service_role has no access to the
// queue tables (spec 005 U3), so entries are created and removed through fixture-only SQL functions, and read
// back through a signed-in manager (RLS) or the public live function.

/** The queue e2e's own restaurant: Full plan, always open, two areas (Sala, Terasa), tables Q1-Q6, T1, T2. */
export const SLUG = "e2e-queue" as const;
/** The Menu-plan fixture: no queue feature. */
export const MENU_SLUG = "e2e-menu" as const;
/** A normal restaurant with two waiting groups, read-only here. */
export const DOOR_SLUG = "barul-vechi" as const;
/**
 * The first waiting group of barul-vechi (Daria Stanciu, +40 721 000 301) and its fixed private token. Its two
 * seeded groups expire 8 hours after the seed ran, so the tests that read them need a database seeded in the last
 * 8 hours: run `pnpm db:reset` first on a local database that has been up for a day (CI always starts fresh). */
export const DARIA = { token: "00000000000000000000000000000b01", phone: "+40721000301" } as const;
export const TUDOR_TOKEN = "00000000000000000000000000000b02";

export const TABLE = {
  Q1: "d0000000-0000-0000-0094-000000000001",
  Q2: "d0000000-0000-0000-0094-000000000002",
  Q3: "d0000000-0000-0000-0094-000000000003",
  Q4: "d0000000-0000-0000-0094-000000000004",
  Q5: "d0000000-0000-0000-0094-000000000005",
  Q6: "d0000000-0000-0000-0094-000000000006",
  T1: "d0000000-0000-0000-0094-000000000007",
  T2: "d0000000-0000-0000-0094-000000000008",
} as const;
/** The first group of barul-vechi (id), for the isolation checks. */
export const DARIA_ID = "10000000-0000-0000-0b01-000000000001";
const ALL_TABLES = Object.values(TABLE);

export const STAFF = {
  owner: "owner@e2e-queue.test",
  manager: "manager@e2e-queue.test",
  host: "host@e2e-queue.test",
  waiter: "waiter@e2e-queue.test",
} as const;

function key(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set (see apps/web/.env.local and the CI env export)`);
  return v;
}

/** The service-role client, as the app's `guest-rpc` helper uses it: the only caller the five guest writes accept (#255). */
export function serviceClient(): SupabaseClient {
  return createClient(localSupabaseUrl(), key("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** A fresh fictional phone per call (the limit is one active entry per phone), typed and stored forms. */
export function guestPhone(): { typed: string; stored: string } {
  const d = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join("");
  const a = `7${d(2)}`;
  const b = d(3);
  const c = d(3);
  return { typed: `+40 ${a} ${b} ${c}`, stored: `+40${a}${b}${c}` };
}

/** A unique one-word group name: "E2E-" and a tag (the cleanup deletes every name starting with "E2E"). */
export const groupName = (tag: string) => `E2E-${tag}${randomBytes(2).toString("hex")}`;

// ---- data -------------------------------------------------------------------------------------------------

/** Remove every "E2E..." group of a restaurant, reset its queue settings, and clear the orders Seat opened. */
export async function cleanupQueue(slug: string = SLUG): Promise<void> {
  const res = await serviceClient().rpc("e2e_queue_cleanup", { p_slug: slug });
  if (res.error) throw new Error(`cleanup queue: ${res.error.message}`);
  // the orders that Seat opened (a host's Seat opens none): only e2e-queue has tables of the e2e
  if (slug === SLUG) await cleanTables(ALL_TABLES);
}

/** Open e2e-queue around the clock, or give it no opening hours at all (closed). */
export async function setHours(open: boolean): Promise<void> {
  const res = await serviceClient().rpc("e2e_queue_hours", { p_open: open });
  if (res.error) throw new Error(`set hours: ${res.error.message}`);
}

export type NewEntry = {
  slug?: string;
  name: string;
  party?: number;
  phone?: string | null;
  status?: "waiting" | "called";
  table?: string | null;
};

/** A group created directly (also on a restaurant without the feature). Returns its private token. */
export async function insertEntry(e: NewEntry): Promise<{ id: string; token: string }> {
  const token = randomBytes(16).toString("hex");
  const res = await serviceClient().rpc("e2e_queue_insert", {
    p_slug: e.slug ?? SLUG,
    p_name: e.name,
    p_party: e.party ?? 2,
    p_phone: e.phone ?? null,
    p_status: e.status ?? "waiting",
    p_token: token,
    p_table_label: e.table ?? null,
  });
  if (res.error) throw new Error(`insert entry: ${res.error.message}`);
  return { id: res.data as string, token };
}

/** Change the queue settings of e2e-queue as its manager (the same function the settings form calls). */
export async function setSettings(
  s: Partial<{
    accepting: boolean;
    max_waiting: number;
    max_party: number;
    avg_turn_minutes: number;
    call_timeout_minutes: number;
  }> = {},
): Promise<void> {
  const manager = await signIn(STAFF.manager);
  const res = await manager.rpc("queue_update_settings", {
    p_tenant_id: TENANT_ID,
    p_accepting: s.accepting ?? true,
    p_max_waiting: s.max_waiting ?? 30,
    p_max_party: s.max_party ?? 8,
    p_avg_turn_minutes: s.avg_turn_minutes ?? 60,
    p_call_timeout_minutes: s.call_timeout_minutes ?? 10,
  });
  if (res.error) throw new Error(`set settings: ${res.error.message}`);
}

export const TENANT_ID = "10000000-0000-0000-0000-000000000094";
/** Barul Vechi's id, for the isolation checks. */
export const DOOR_TENANT_ID = "10000000-0000-0000-0000-000000000002";

export type EntryRow = {
  id: string;
  status: string;
  table_id: string | null;
  party: number;
  phone: string | null;
  source: string;
  position: number;
};

/** A group by name, read as the restaurant's manager (RLS: only that restaurant's staff see it). */
export async function entryByName(name: string): Promise<EntryRow | null> {
  const manager = await signIn(STAFF.manager);
  const res = await manager
    .from("queue_entries")
    .select("id,status,table_id,party,phone,source,position")
    .eq("name", name)
    .limit(1);
  if (res.error) throw new Error(`read entry: ${res.error.message}`);
  return (res.data[0] as EntryRow | undefined) ?? null;
}

/** The public client of a guest (anon key): the only thing it may call is the public queue functions. */
export function anonClient(): SupabaseClient {
  return createClient(localSupabaseUrl(), key("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function signIn(email: string): Promise<SupabaseClient> {
  const client = createClient(localSupabaseUrl(), key("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw new Error(`sign in ${email}: ${error.message}`);
  return client;
}

// ---- browser ----------------------------------------------------------------------------------------------

/** Email login of a restaurant by path; waits until the redirect left the login page. */
export async function staffLogin(page: Page, email: string, slug: string = SLUG) {
  await page.goto(`/r/${slug}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.endsWith("/login"));
}

/** `/pos/queue` with the Realtime channel live. */
export async function openStaffQueue(page: Page, slug: string = SLUG) {
  await page.goto(`/r/${slug}/pos/queue`);
  await expect(page.getByRole("heading", { level: 1, name: "Queue" })).toBeVisible();
  await expect(page.getByRole("status").getByText("Live")).toBeVisible();
}

/** The row of a group on the staff list. */
export const row = (page: Page, name: string): Locator =>
  page.getByTestId("queue-entry").filter({ hasText: name });

/** The staff form "Add to the queue". */
export async function addWalkIn(
  page: Page,
  who: { name: string; party?: number; phone?: string },
): Promise<void> {
  const form = page.getByRole("complementary", { name: "Add to the queue" });
  await form.getByLabel("Name", { exact: true }).fill(who.name);
  if (who.party !== undefined)
    await form.getByRole("textbox", { name: "Party size" }).fill(String(who.party));
  if (who.phone) await form.getByLabel("Phone (optional)").fill(who.phone);
  await form.getByRole("button", { name: "Add to the queue" }).click();
}

/** The guest's join form on `/queue`: name, optional phone and party (the stepper starts at 2). */
export async function fillJoin(
  page: Page,
  who: { name: string; phone?: string; party?: number },
): Promise<void> {
  const more = page.getByRole("button", { name: "More guests" });
  const fewer = page.getByRole("button", { name: "Fewer guests" });
  const target = who.party ?? 2;
  for (let i = 2; i < target; i++) await more.click();
  for (let i = 2; i > target; i--) await fewer.click();
  await expect(page.getByTestId("party-value")).toContainText(String(target));
  await page.locator("#queue-name").fill(who.name);
  if (who.phone) await page.locator("#queue-phone").fill(who.phone);
}

/** Joins as a guest and waits for the live page. Returns the private path. */
export async function joinAsGuest(
  page: Page,
  who: { name: string; phone?: string; party?: number },
  slug: string = SLUG,
): Promise<string> {
  await page.goto(`/r/${slug}/queue`);
  await fillJoin(page, who);
  await page.getByRole("button", { name: "Join the queue", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/r/${slug}/queue/[0-9a-f]{32}$`));
  return new URL(page.url()).pathname;
}

/**
 * Make a polling page (the live page every 10 s, the screen every 5 s) refresh at once, the way regaining focus
 * does, and retry the assertion until it holds. Never a sleep: each round nudges, then asserts briefly.
 */
export async function eventually(page: Page, assertion: () => Promise<void>, timeout = 30_000) {
  await expect(async () => {
    await page.evaluate('window.dispatchEvent(new Event("focus"))');
    await assertion();
  }).toPass({ timeout, intervals: [250, 500, 1000] });
}

/** Put a marker on the document: it survives only while nothing reloads the page (see `isMarked`). */
export async function markPage(page: Page): Promise<void> {
  await page.evaluate("window.__queueE2eKept = true");
}

/** True while the page is the one that `markPage` marked, i.e. it was never reloaded. */
export async function isMarked(page: Page): Promise<boolean> {
  return (await page.evaluate("window.__queueE2eKept === true")) as boolean;
}
