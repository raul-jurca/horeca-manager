import { reservationsCopy } from "@/lib/copy/reservations";
import type { ReservationActionResult } from "./types";

/**
 * Run a Server Action from the browser. Expected failures already come back as values; this also turns a
 * rejection (the framework's 403 or a redirect for a lapsed session, a network error) into the same
 * shape, so a screen shows a message instead of throwing into the error boundary.
 */
export async function safeCall<T>(
  op: () => Promise<ReservationActionResult<T>>,
): Promise<ReservationActionResult<T>> {
  try {
    return await op();
  } catch {
    return {
      ok: false,
      error: { code: "internal", message: reservationsCopy.staff.sessionError },
    };
  }
}
