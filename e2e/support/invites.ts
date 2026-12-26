import { createClient } from "@supabase/supabase-js";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { localSupabaseUrl } from "../pos-support";
import { confirmLinkOf, type MailMessage } from "./mailpit";

/** Support of the invite e2e (spec 010 AC 9, 10, 13). Service role, local only (localSupabaseUrl refuses anything else). */

/** Unique per spec run and per call: slugs are `run-<id>` (the only ones e2e_drop_tenant accepts), emails `.test`. */
export function uniqueId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`.toLowerCase();
}

export function serviceDb() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set (see the CI env export)");
  return createClient(localSupabaseUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** What a test created, so its afterAll can remove it. */
export class Cleanup {
  readonly slugs: string[] = [];
  readonly emails: string[] = [];

  /** Drop the run- restaurants first (members, invites, audit), then the auth users. Never throws on the first miss. */
  async run(): Promise<void> {
    const db = serviceDb();
    const errors: string[] = [];
    for (const slug of this.slugs) {
      const res = await db.rpc("e2e_drop_tenant", { p_slug: slug });
      if (res.error) errors.push(`drop ${slug}: ${res.error.message}`);
    }
    for (let page = 1; ; page++) {
      const list = await db.auth.admin.listUsers({ page, perPage: 200 });
      if (list.error) {
        errors.push(`list users: ${list.error.message}`);
        break;
      }
      for (const u of list.data.users) {
        if (u.email && this.emails.includes(u.email.toLowerCase())) {
          const res = await db.auth.admin.deleteUser(u.id);
          if (res.error) errors.push(`delete ${u.email}: ${res.error.message}`);
        }
      }
      if (list.data.users.length < 200) break;
    }
    if (errors.length > 0) throw new Error(`e2e cleanup failed:\n${errors.join("\n")}`);
  }
}

/** A confirmed user with a password (an "existing user" for the invite: the invite sends them a sign-in link). */
export async function createConfirmedUser(email: string, password: string): Promise<string> {
  const res = await serviceDb().auth.admin.createUser({ email, password, email_confirm: true });
  if (res.error) throw new Error(`create user ${email}: ${res.error.message}`);
  return res.data.user.id;
}

/** Id of the invite for an email in a restaurant (the invite page's address). */
export async function inviteIdOf(slug: string, email: string): Promise<string> {
  const db = serviceDb();
  const tenant = await db.from("tenants").select("id").eq("slug", slug).single();
  if (tenant.error) throw new Error(`tenant ${slug}: ${tenant.error.message}`);
  const invite = await db
    .from("tenant_invites")
    .select("id")
    .eq("tenant_id", tenant.data.id)
    .eq("email", email)
    .single();
  if (invite.error) throw new Error(`invite ${email}: ${invite.error.message}`);
  return invite.data.id as string;
}

/** Fill the "New restaurant" form (Menu plan unless `plan` says otherwise) and wait for its details page; returns that path. */
export async function createRestaurant(
  page: Page,
  name: string,
  slug: string,
  plan: "Menu" | "Service" | "Full" = "Menu",
): Promise<string> {
  await page.goto("/admin/tenants/new");
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await page.getByRole("textbox", { name: "Slug", exact: true }).fill(slug);
  await page.getByRole("combobox", { name: "Plan", exact: true }).selectOption({ label: plan });
  await page.getByRole("button", { name: "Create restaurant" }).click();
  await expect(page).toHaveURL(/\/admin\/tenants\/[0-9a-f-]{36}$/);
  return new URL(page.url()).pathname;
}

/** Store an owner invite on the details page (not sent yet). */
export async function storeInvite(page: Page, detailsUrl: string, email: string): Promise<void> {
  await page.goto(detailsUrl);
  const main = page.locator("main:visible");
  await main.getByLabel("Owner email").fill(email);
  await main.getByRole("button", { name: "Invite owner" }).click();
  await expect(
    main.getByRole("status").filter({ hasText: `Invite stored for ${email}.` }),
  ).toBeVisible();
}

/** Click Send (or Resend) on an invite and wait for the success line. */
export async function sendInvite(
  page: Page,
  email: string,
  button: "Send" | "Resend" = "Send",
): Promise<void> {
  const main = page.locator("main:visible");
  await main.getByRole("button", { name: `${button} invite to ${email}` }).click();
  await expect(
    main
      .getByRole("status")
      .filter({ hasText: new RegExp(`Invite sent to ${email}\\. It is valid until .+\\.`) }),
  ).toBeVisible();
}

/** The link of an invite mail opened in a FRESH browser context (no shared cookies): lands on "Continue". */
export async function openMailLink(
  browser: Browser,
  baseURL: string,
  message: MailMessage,
): Promise<{ context: BrowserContext; page: Page }> {
  const link = await confirmLinkOf(message, baseURL);
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.goto(link);
  return { context, page };
}
