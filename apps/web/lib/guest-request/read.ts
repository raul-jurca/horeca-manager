import { guestRequestStatusRowSchema, type GuestRequestStatusRow } from "@repo/shared";

/** A client with `rpc`, such as the anon client of the browser or the cookie-less one of the server. */
export type StatusClient = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{
    data: unknown;
    error: { message?: string | null; code?: string | null } | null;
  }>;
};

export type StatusOutcome =
  | { kind: "ok"; status: GuestRequestStatusRow }
  /** GR001: unknown, replaced or another restaurant's code. The answer is the same for all three. */
  | { kind: "gone" }
  | { kind: "error"; code: string | null };

/**
 * `guest_request_status`, the anon read the page renders first and then polls (AC 10). Table codes are 128 random bits
 * and are checked together with the slug in the function, so there is nothing to enumerate.
 */
export async function readGuestRequestStatus(
  client: StatusClient,
  slug: string,
  token: string,
): Promise<StatusOutcome> {
  let res;
  try {
    res = await client.rpc("guest_request_status", { p_slug: slug, p_token: token });
  } catch {
    return { kind: "error", code: null };
  }
  if (res.error) {
    if (res.error.message === "not_found" || res.error.code === "GR001") return { kind: "gone" };
    return { kind: "error", code: res.error.message ?? res.error.code ?? null };
  }
  const row = guestRequestStatusRowSchema.safeParse(
    Array.isArray(res.data) ? res.data[0] : undefined,
  );
  return row.success ? { kind: "ok", status: row.data } : { kind: "error", code: "bad_row" };
}
