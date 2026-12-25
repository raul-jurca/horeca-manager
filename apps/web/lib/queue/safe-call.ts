import { queueCopy } from "@/lib/copy/queue";
import type { QueueActionResult } from "./types";

/**
 * Run a Server Action from the browser. Expected failures already come back as values; this also turns a
 * rejection (the framework's 403 or a redirect for a lapsed session, a network error) into the same shape.
 */
export async function safeCall<T>(
  op: () => Promise<QueueActionResult<T>>,
): Promise<QueueActionResult<T>> {
  try {
    return await op();
  } catch {
    return { ok: false, error: { code: "internal", message: queueCopy.staff.sessionError } };
  }
}
