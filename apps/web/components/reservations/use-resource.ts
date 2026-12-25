"use client";

import { useEffect, useRef, useState } from "react";
import { safeCall } from "@/lib/reservations/safe-call";
import type { ReservationActionError, ReservationActionResult } from "@/lib/reservations/types";

export type Resource<T> =
  | { status: "loading" }
  | { status: "ready"; data: T }
  | { status: "error"; error: ReservationActionError };

/**
 * Load data for a key through a Server Action. The key says what is wanted (`null` waits); a new key
 * is "loading" immediately, and an answer for an old key is dropped. Loading is derived from the key, so
 * nothing sets state synchronously inside the effect.
 */
export function useResource<T>(
  key: string | null,
  load: () => Promise<ReservationActionResult<T>>,
): Resource<T> {
  const [state, setState] = useState<{ key: string; res: ReservationActionResult<T> } | null>(null);
  const loader = useRef(load);
  useEffect(() => {
    loader.current = load;
  });
  useEffect(() => {
    if (key === null) return;
    let stale = false;
    void safeCall(() => loader.current()).then((res) => {
      if (!stale) setState({ key, res });
    });
    return () => {
      stale = true;
    };
  }, [key]);
  if (key === null || state?.key !== key) return { status: "loading" };
  return state.res.ok
    ? { status: "ready", data: state.res.data }
    : { status: "error", error: state.res.error };
}
