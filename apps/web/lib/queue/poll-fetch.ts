import { z } from "zod";
import {
  queueEtaInputsSchema,
  queueLiveSchema,
  queueScreenRowSchema,
  queueStatusResultSchema,
  type QueueLive,
  type QueueScreenRow,
  type QueueStatusResult,
} from "@repo/shared";
import { estimateQueue, type EntryEstimate, type QueueEtaInputs } from "@/lib/domain/queue/eta";
import { createServerClock } from "@/lib/domain/queue/server-clock";
import { mapQueueError } from "./errors";
import type { QueueActionError } from "./types";

/**
 * One poll of the public queue functions (spec AC 5a, plan U5), as pure async functions over any client with
 * `rpc`. The browser hook (`poll.ts`) passes the anon client. Each poll builds a server clock from ITS OWN
 * `server_now` and runs `estimateQueue` at that instant, so the device clock never matters and an estimate is
 * the same number as the server's. Failures throw `QueuePollError`; the hook keeps the last good state.
 */

export type RpcClient = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{
    data: unknown;
    error: { message?: string | null; details?: string | null; code?: string | null } | null;
  }>;
};

export class QueuePollError extends Error {
  constructor(readonly error: QueueActionError) {
    super(error.code);
    this.name = "QueuePollError";
  }
}

async function call<T>(
  client: RpcClient,
  fn: string,
  args: Record<string, unknown>,
  parse: (data: unknown) => { success: true; data: T } | { success: false },
): Promise<T> {
  let res;
  try {
    res = await client.rpc(fn, args);
  } catch {
    throw new QueuePollError({ code: "internal", message: "Network error" });
  }
  if (res.error) throw new QueuePollError(mapQueueError(res.error));
  const parsed = parse(res.data);
  if (!parsed.success) throw new QueuePollError(mapQueueError(null));
  return parsed.data;
}

const first =
  <S extends z.ZodType>(schema: S) =>
  (data: unknown) =>
    schema.safeParse(Array.isArray(data) ? data[0] : undefined);
const all =
  <S extends z.ZodType>(schema: S) =>
  (data: unknown) =>
    z.array(schema).safeParse(data ?? []);

/** Estimates at the instant this poll's `server_now` names (server time, not the device's). */
export function estimatesAtServerNow(inputs: QueueEtaInputs): EntryEstimate[] {
  try {
    return estimateQueue(inputs, createServerClock(inputs.server_now).now());
  } catch (e) {
    if (e instanceof RangeError) throw new QueuePollError(mapQueueError(null));
    throw e;
  }
}

async function etaInputs(client: RpcClient, slug: string): Promise<QueueEtaInputs> {
  return call(client, "queue_eta_inputs", { p_slug: slug }, first(queueEtaInputsSchema));
}

export type LiveSnapshot = {
  live: QueueLive;
  /** Waiting only; null while called or closed, when no table fits, or when the plan lost `queue`. */
  estimate: EntryEstimate | null;
  /** Server time of this poll, or null when no estimate was read. */
  serverNow: string | null;
};

/**
 * `queue_live`, plus the estimate while the entry waits. The link outlives a downgrade: no estimate then, no error.
 * `withEstimate: false` (a deactivated restaurant, spec 009 amendment 3, AC 11) reads only `queue_live`: the estimate
 * inputs would be refused (QU010) and no ETA is shown.
 */
export async function pollLive(
  client: RpcClient,
  slug: string,
  token: string,
  withEstimate = true,
): Promise<LiveSnapshot> {
  const live = await call(
    client,
    "queue_live",
    { p_slug: slug, p_token: token },
    first(queueLiveSchema),
  );
  if (!withEstimate || live.status !== "waiting") return { live, estimate: null, serverNow: null };
  let inputs: QueueEtaInputs;
  try {
    inputs = await etaInputs(client, slug);
  } catch (e) {
    if (e instanceof QueuePollError && e.error.code === "feature_not_in_plan") {
      return { live, estimate: null, serverNow: null };
    }
    throw e;
  }
  const estimate =
    estimatesAtServerNow(inputs).find((x) => x.position === live.queue_position) ?? null;
  return { live, estimate, serverNow: inputs.server_now };
}

export type ScreenSnapshot = {
  rows: QueueScreenRow[];
  /** One per waiting group, by `position` (the same number as `queue_position` of a row). */
  estimates: EntryEstimate[];
  inputs: QueueEtaInputs;
  serverNow: string;
};

export async function pollScreen(client: RpcClient, slug: string): Promise<ScreenSnapshot> {
  const [rows, inputs] = await Promise.all([
    call(client, "queue_screen", { p_slug: slug }, all(queueScreenRowSchema)),
    etaInputs(client, slug),
  ]);
  return { rows, inputs, estimates: estimatesAtServerNow(inputs), serverNow: inputs.server_now };
}

export type StatusSnapshot = {
  status: QueueStatusResult;
  inputs: QueueEtaInputs;
  estimates: EntryEstimate[];
  serverNow: string;
};

/** The card and the join page: groups, accepting, `max_party`, and the inputs to price any party. */
export async function pollStatus(client: RpcClient, slug: string): Promise<StatusSnapshot> {
  const [status, inputs] = await Promise.all([
    call(client, "queue_status", { p_slug: slug }, first(queueStatusResultSchema)),
    etaInputs(client, slug),
  ]);
  return { status, inputs, estimates: estimatesAtServerNow(inputs), serverNow: inputs.server_now };
}
