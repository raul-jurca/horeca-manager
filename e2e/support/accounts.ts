import { createClient } from "@supabase/supabase-js";
import type { TestInfo } from "@playwright/test";
import { PASSWORD } from "../helpers";
import { localSupabaseUrl } from "../pos-support";

/**
 * Fixture users of the account e2e (supabase/seed-fixtures.sql): waiters of e2e-service, one per kind and per
 * Playwright project, because desktop and tablet run the same spec at the same time.
 */
export const ACCOUNT_SLUG = "e2e-service";
export const NAME_PREFIX = {
  profile: "Profile",
  password: "Password",
  reset: "Reset",
  theme: "Theme",
  control: "Control",
} as const;
export type Kind = keyof typeof NAME_PREFIX;

const SUFFIX = {
  profile: ["a1", "a2"],
  password: ["a3", "a4"],
  reset: ["a5", "a6"],
  theme: ["a7", "a8"],
  control: ["a9", "aa"],
} as const;

export function accountUser(kind: Kind, info: TestInfo) {
  const tablet = info.project.name === "tablet";
  if (!tablet && info.project.name !== "desktop") {
    throw new Error(`account e2e runs in desktop and tablet only, not ${info.project.name}`);
  }
  const project = tablet ? "tablet" : "desktop";
  return {
    id: `11111111-0000-0000-0000-0000000000${SUFFIX[kind][tablet ? 1 : 0]}`,
    email: `acct-${kind}-${project}@e2e-service.test`,
    seededName: `${NAME_PREFIX[kind]} ${tablet ? "Tablet" : "Desktop"} Tester`,
  };
}

function serviceDb() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set (see the CI env export)");
  return createClient(localSupabaseUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Back to the seeded state of a user: password, display name and theme (service role, local only). */
export async function restoreAccountUser(user: ReturnType<typeof accountUser>): Promise<void> {
  const db = serviceDb();
  const pw = await db.auth.admin.updateUserById(user.id, { password: PASSWORD });
  if (pw.error) throw new Error(`restore password: ${pw.error.message}`);
  const name = await db
    .from("tenant_members")
    .update({ display_name: user.seededName })
    .eq("user_id", user.id);
  if (name.error) throw new Error(`restore name: ${name.error.message}`);
  const theme = await db.from("user_settings").delete().eq("user_id", user.id);
  if (theme.error) throw new Error(`restore theme: ${theme.error.message}`);
}
