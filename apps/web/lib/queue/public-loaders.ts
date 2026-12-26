import "server-only";
import { z } from "zod";
import {
  manageTokenSchema,
  queueAreaSchema,
  type QueueArea,
  type QueueEtaInputsResult,
  type QueueStatusResult,
  queueEtaInputsSchema,
  queueLiveSchema,
  queueScreenRowSchema,
  queueStatusResultSchema,
  tenantSlugSchema,
} from "@repo/shared";
import { createPublicClient } from "@/lib/supabase/public";
import { mapQueueError, queueError } from "./errors";
import { estimatesFor } from "./estimates";
import type {
  PublicQueueLive,
  PublicQueueScreen,
  PublicQueueSnapshot,
  QueueActionResult,
} from "./types";

/*
 * Guest reads for the FIRST server render (no login). They call the public security definer functions with the
 * cookie-less anon client; the functions return only what a guest may see (never a phone or an id). The tenant
 * is the route slug. Request-time only: never inside `"use cache"` (spec AC 5a), because the answer changes every
 * few seconds and `queue_live` is private to one link. After this render the browser polls the same functions
 * itself (`lib/queue/poll.ts`).
 */

type Row<T> = QueueActionResult<T>;
type RpcName = "queue_status" | "queue_areas" | "queue_eta_inputs" | "queue_live" | "queue_screen";

/** One public function call; `pick` turns the rows into the value (a schema parse). */
async function rpc<T>(
  fn: RpcName,
  args: { p_slug: string; p_token?: string },
  pick: (data: unknown) => { success: true; data: T } | { success: false },
): Promise<Row<T>> {
  const { data, error } = await createPublicClient().rpc(fn, args as never);
  if (error) return { ok: false, error: mapQueueError(error) };
  const parsed = pick(data);
  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, error: queueError("internal") };
}

const first =
  <S extends z.ZodType>(schema: S) =>
  (data: unknown) =>
    schema.safeParse(Array.isArray(data) ? data[0] : undefined);
const all =
  <S extends z.ZodType>(schema: S) =>
  (data: unknown) =>
    z.array(schema).safeParse(data ?? []);

const slugOf = (slug: string) => tenantSlugSchema.safeParse(slug);
const badSlug = { ok: false, error: queueError("not_found") } as const;

/** Groups waiting, accepting, `max_party`, `open_now`. `feature_not_in_plan` when the plan lacks `queue`. */
export async function getQueueStatus(slug: string): Promise<Row<QueueStatusResult>> {
  const s = slugOf(slug);
  if (!s.success) return badSlug;
  return rpc("queue_status", { p_slug: s.data }, first(queueStatusResultSchema));
}

export async function getQueueAreas(slug: string): Promise<Row<QueueArea[]>> {
  const s = slugOf(slug);
  if (!s.success) return badSlug;
  return rpc("queue_areas", { p_slug: s.data }, all(queueAreaSchema));
}

/** The inputs of every estimate (`queue_eta_inputs`). */
export async function getQueueEtaInputs(slug: string): Promise<Row<QueueEtaInputsResult>> {
  const s = slugOf(slug);
  if (!s.success) return badSlug;
  return rpc("queue_eta_inputs", { p_slug: s.data }, first(queueEtaInputsSchema));
}

/**
 * Everything the card and the join page need for the first render: status, areas, the estimate inputs and the
 * server's estimates (`estimateQueue`). The three reads run in parallel; the first error is returned.
 */
export async function getPublicQueue(slug: string): Promise<Row<PublicQueueSnapshot>> {
  const [status, areas, inputs] = await Promise.all([
    getQueueStatus(slug),
    getQueueAreas(slug),
    getQueueEtaInputs(slug),
  ]);
  if (!status.ok) return status;
  if (!areas.ok) return areas;
  if (!inputs.ok) return inputs;
  try {
    return {
      ok: true,
      data: {
        status: status.data,
        areas: areas.data,
        inputs: inputs.data,
        estimates: estimatesFor(inputs.data),
      },
    };
  } catch (e) {
    if (e instanceof RangeError) return { ok: false, error: queueError("internal") };
    throw e;
  }
}

/**
 * The entry behind a private link, or null. An unknown slug, a malformed token, an unknown token and another
 * tenant's token are all null. No plan check: the link outlives a downgrade (spec AC 4), so a plan that lost
 * `queue` has no estimate (`inputs` and `estimate` are null) but still has the entry. Throws on an unexpected
 * database error (the page's error boundary). With `closed` (a deactivated restaurant) it reads `queue_live` alone and
 * returns no estimate.
 */
export async function getQueueLive(
  slug: string,
  token: string,
  opts: { closed?: boolean } = {},
): Promise<PublicQueueLive | null> {
  const s = slugOf(slug);
  const t = manageTokenSchema.safeParse(token);
  if (!s.success || !t.success) return null;
  const live = await rpc("queue_live", { p_slug: s.data, p_token: t.data }, first(queueLiveSchema));
  if (!live.ok) {
    if (live.error.code === "not_found") return null;
    throw new Error("Failed to load the queue entry");
  }
  const entry = live.data;
  // A deactivated restaurant (spec 009 amendment 3, AC 11): `queue_live` only. `queue_eta_inputs` would raise QU010.
  if (opts.closed || entry.status !== "waiting")
    return { live: entry, inputs: null, estimate: null };
  const inputs = await getQueueEtaInputs(s.data);
  if (!inputs.ok) {
    if (inputs.error.code === "feature_not_in_plan")
      return { live: entry, inputs: null, estimate: null };
    throw new Error("Failed to load the queue estimate");
  }
  let estimate = null;
  try {
    estimate = estimatesFor(inputs.data).find((e) => e.position === entry.queue_position) ?? null;
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
  }
  return { live: entry, inputs: inputs.data, estimate };
}

/** The entrance screen: called entries, the next five, and an estimate per waiting row. Needs the feature. */
export async function getQueueScreen(slug: string): Promise<Row<PublicQueueScreen>> {
  const s = slugOf(slug);
  if (!s.success) return badSlug;
  const [rows, inputs] = await Promise.all([
    rpc("queue_screen", { p_slug: s.data }, all(queueScreenRowSchema)),
    getQueueEtaInputs(s.data),
  ]);
  if (!rows.ok) return rows;
  if (!inputs.ok) return inputs;
  try {
    return {
      ok: true,
      data: {
        rows: rows.data,
        inputs: inputs.data,
        estimates: estimatesFor(inputs.data),
      },
    };
  } catch (e) {
    if (e instanceof RangeError) return { ok: false, error: queueError("internal") };
    throw e;
  }
}
