"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { debounce, tenantChannelName, type TenantTopic } from "./channel";

export type TenantChannelStatus = "connecting" | "live" | "offline";

export type UseTenantChannelOptions = {
  tenantId: string;
  topic?: TenantTopic;
  /** A change was broadcast (debounced). Reload the snapshot. */
  onChange: () => void;
  /**
   * The channel is (re)subscribed, or the session token was refreshed. Reload the snapshot:
   * anything broadcast while the socket was down or the token had lapsed was missed.
   */
  onSubscribed: () => void;
  /** Quiet period that merges a burst of changes into one `onChange`. Default 150 ms. */
  debounceMs?: number;
};

/**
 * Subscribe to the private Broadcast channel `tenant:<tenantId>:<topic>`. Messages are reload
 * signals only (no data worth patching), so the caller reloads its snapshot in both callbacks.
 * The channel is private: it needs the user's JWT (`realtime.setAuth`), which is renewed on
 * `TOKEN_REFRESHED`. realtime-js rejoins after a dropped connection; each rejoin reports
 * SUBSCRIBED again. Returns the connection status for an offline indicator.
 */
export function useTenantChannel(opts: UseTenantChannelOptions): TenantChannelStatus {
  const { tenantId, topic = "orders", debounceMs = 150 } = opts;
  const [status, setStatus] = useState<TenantChannelStatus>("connecting");
  // Latest callbacks without resubscribing when the caller's closures change.
  const callbacks = useRef({ onChange: opts.onChange, onSubscribed: opts.onSubscribed });
  useEffect(() => {
    callbacks.current = { onChange: opts.onChange, onSubscribed: opts.onSubscribed };
  });

  useEffect(() => {
    const supabase = createClient();
    const notifyChange = debounce(() => callbacks.current.onChange(), debounceMs);
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | undefined;

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        // Do not keep receiving a tenant's changes on a shared tablet after sign-out.
        notifyChange.cancel();
        if (channel) void supabase.removeChannel(channel);
        channel = undefined;
        setStatus("offline");
        return;
      }
      if (event !== "TOKEN_REFRESHED" || !session) return;
      // supabase-js also forwards the token; doing it here lets us reload once it is in place,
      // since changes sent while the old token had lapsed were missed.
      void supabase.realtime.setAuth(session.access_token).then(() => {
        if (!cancelled && channel) callbacks.current.onSubscribed();
      });
    });

    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      const token = data.session?.access_token;
      if (!token) {
        setStatus("offline");
        return;
      }
      await supabase.realtime.setAuth(token);
      if (cancelled) return;

      channel = supabase
        .channel(tenantChannelName(tenantId, topic), { config: { private: true } })
        .on("broadcast", { event: "*" }, () => notifyChange())
        .subscribe((s) => {
          if (cancelled) return;
          if (s === "SUBSCRIBED") {
            setStatus("live");
            callbacks.current.onSubscribed();
          } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") {
            setStatus("offline");
          }
        });
    })();

    return () => {
      cancelled = true;
      notifyChange.cancel();
      authListener.subscription.unsubscribe();
      if (channel) void supabase.removeChannel(channel);
    };
  }, [tenantId, topic, debounceMs]);

  return status;
}
