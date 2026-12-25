import { createServerClock } from "@/lib/domain/queue/server-clock";
import { estimateQueue, type EntryEstimate, type QueueEtaInputs } from "@/lib/domain/queue/eta";

/**
 * Estimates of every waiting entry in `inputs`, at the server's own `server_now` of those inputs. The one
 * call site of `estimateQueue` for the server render and for the polling client (U1): both pass the result of
 * `queue_eta_inputs`, and time is the server's, never the device's. Throws `RangeError` on an invalid instant or
 * `avg_turn_minutes`; callers decide what an unreadable input means.
 */
export function estimatesFor(inputs: QueueEtaInputs): EntryEstimate[] {
  const clock = createServerClock(inputs.server_now);
  return estimateQueue(inputs, clock.now());
}

/** Same as `estimatesFor`, but an invalid input is `null` instead of an exception. */
export function safeEstimatesFor(inputs: QueueEtaInputs): EntryEstimate[] | null {
  try {
    return estimatesFor(inputs);
  } catch (e) {
    if (e instanceof RangeError) return null;
    throw e;
  }
}
