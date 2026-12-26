"use server";

import { replaceTableCode } from "@/lib/manage/table-codes";

/**
 * Server Action of the table codes in `/manage/qr` (spec 008 AC 5). Thin: `replaceTableCode` starts with
 * `requireManage(slug, "guest_requests")` (session, owner or manager, plan, manage token), parses `{ table_id }`, and
 * makes one definer call. Answers `{ ok: true, data: { table_id } } | { ok: false, error, detail? }`.
 */
export async function replaceTableCodeAction(slug: string, input: unknown) {
  return replaceTableCode(slug, input);
}
