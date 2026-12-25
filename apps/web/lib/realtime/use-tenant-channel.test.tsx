// @vitest-environment jsdom
import { StrictMode, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TENANT = "11111111-1111-4111-8111-111111111111";

const h = vi.hoisted(() => ({
  getSession: vi.fn(),
  setAuth: vi.fn(),
  removeChannel: vi.fn(),
  unsubscribe: vi.fn(),
  channelFn: vi.fn(),
  authCb: undefined as undefined | ((event: string, session: unknown) => void),
  onBroadcast: undefined as undefined | ((message?: { payload?: unknown }) => void),
  onStatus: undefined as undefined | ((s: string) => void),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getSession: h.getSession,
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        h.authCb = cb;
        return { data: { subscription: { unsubscribe: h.unsubscribe } } };
      },
    },
    realtime: { setAuth: h.setAuth },
    removeChannel: h.removeChannel,
    channel: (name: string, opts: unknown) => {
      h.channelFn(name, opts);
      const ch = {
        on: (_t: string, _f: unknown, cb: (message?: { payload?: unknown }) => void) => {
          h.onBroadcast = cb;
          return ch;
        },
        subscribe: (cb: (s: string) => void) => {
          h.onStatus = cb;
          return ch;
        },
      };
      return ch;
    },
  }),
}));

import { useQueueChannel } from "./use-queue-channel";
import { useReservationsChannel } from "./use-reservations-channel";
import { useTablesChannel } from "./use-tables-channel";
import { useTenantChannel } from "./use-tenant-channel";

const wrapper = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;
const flush = () => act(async () => void (await Promise.resolve()));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  h.getSession.mockResolvedValue({ data: { session: { access_token: "jwt-1" } } });
  h.setAuth.mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

function setup() {
  const onChange = vi.fn();
  const onSubscribed = vi.fn();
  const hook = renderHook(() => useTenantChannel({ tenantId: TENANT, onChange, onSubscribed }), {
    wrapper,
  });
  return { onChange, onSubscribed, ...hook };
}

describe("useTenantChannel", () => {
  it("joins tenant:<id>:plan, and leaves the channel on unmount", async () => {
    const hook = renderHook(
      () =>
        useTenantChannel({
          tenantId: TENANT,
          topic: "plan",
          onChange: vi.fn(),
          onSubscribed: vi.fn(),
        }),
      { wrapper },
    );
    await flush();
    await flush();
    expect(h.channelFn).toHaveBeenLastCalledWith(`tenant:${TENANT}:plan`, {
      config: { private: true },
    });
    hook.unmount();
    expect(h.removeChannel).toHaveBeenCalled();
  });

  it("authenticates, joins the private tenant channel and reports status", async () => {
    const { result, onSubscribed } = setup();
    await flush();
    await flush();
    expect(h.setAuth).toHaveBeenCalledWith("jwt-1");
    expect(h.channelFn).toHaveBeenLastCalledWith(`tenant:${TENANT}:orders`, {
      config: { private: true },
    });
    expect(result.current).toBe("connecting");

    act(() => h.onStatus!("SUBSCRIBED"));
    expect(result.current).toBe("live");
    expect(onSubscribed).toHaveBeenCalledTimes(1);

    act(() => h.onStatus!("SUBSCRIBED")); // a reconnect reports SUBSCRIBED again
    expect(onSubscribed).toHaveBeenCalledTimes(2);

    act(() => h.onStatus!("CHANNEL_ERROR"));
    expect(result.current).toBe("offline");
  });

  it("merges a burst of broadcasts into one onChange", async () => {
    const { onChange } = setup();
    await flush();
    await flush();
    act(() => {
      h.onBroadcast!();
      h.onBroadcast!();
      h.onBroadcast!();
    });
    expect(onChange).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(150));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("goes offline without a session and never joins", async () => {
    h.getSession.mockResolvedValue({ data: { session: null } });
    const { result } = setup();
    await flush();
    await flush();
    expect(result.current).toBe("offline");
    expect(h.channelFn).not.toHaveBeenCalled();
  });

  it("re-authenticates and reloads on TOKEN_REFRESHED", async () => {
    const { onSubscribed } = setup();
    await flush();
    await flush();
    act(() => h.onStatus!("SUBSCRIBED"));
    onSubscribed.mockClear();
    await act(async () => {
      h.authCb!("TOKEN_REFRESHED", { access_token: "jwt-2" });
      await Promise.resolve();
    });
    expect(h.setAuth).toHaveBeenLastCalledWith("jwt-2");
    expect(onSubscribed).toHaveBeenCalledTimes(1);
  });

  it("leaves the channel on sign-out", async () => {
    const { result } = setup();
    await flush();
    await flush();
    h.removeChannel.mockClear();
    act(() => h.authCb!("SIGNED_OUT", null));
    expect(h.removeChannel).toHaveBeenCalledTimes(1);
    expect(result.current).toBe("offline");
  });

  it("removes its channel and listener on unmount (StrictMode leaves one live channel)", async () => {
    const { unmount, onChange } = setup();
    await flush();
    await flush();
    // StrictMode mounts, cleans up and mounts again: the first run was cancelled before joining.
    expect(h.channelFn).toHaveBeenCalledTimes(1);
    act(() => h.onBroadcast!());
    unmount();
    expect(h.removeChannel).toHaveBeenCalledTimes(1);
    expect(h.unsubscribe).toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(500));
    expect(onChange).not.toHaveBeenCalled(); // pending debounce was cancelled
  });
});

describe("useReservationsChannel", () => {
  it("joins tenant:<id>:reservations and refetches on a broadcast", async () => {
    const onChange = vi.fn();
    const onSubscribed = vi.fn();
    const { result } = renderHook(
      () => useReservationsChannel({ tenantId: TENANT, onChange, onSubscribed, debounceMs: 10 }),
      { wrapper },
    );
    await flush();
    await flush();
    expect(h.channelFn).toHaveBeenLastCalledWith(`tenant:${TENANT}:reservations`, {
      config: { private: true },
    });
    act(() => h.onStatus!("SUBSCRIBED"));
    expect(result.current).toBe("live");
    expect(onSubscribed).toHaveBeenCalled();
    act(() => {
      h.onBroadcast!();
      vi.advanceTimersByTime(20);
    });
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("useQueueChannel", () => {
  it("joins the private channel tenant:<id>:queue and refetches on a broadcast", async () => {
    const onChange = vi.fn();
    const onSubscribed = vi.fn();
    const { result } = renderHook(
      () => useQueueChannel({ tenantId: TENANT, onChange, onSubscribed, debounceMs: 10 }),
      { wrapper },
    );
    await flush();
    await flush();
    expect(h.channelFn).toHaveBeenLastCalledWith(`tenant:${TENANT}:queue`, {
      config: { private: true },
    });
    act(() => h.onStatus!("SUBSCRIBED"));
    expect(result.current).toBe("live");
    expect(onSubscribed).toHaveBeenCalled();
    act(() => {
      h.onBroadcast!();
      h.onBroadcast!();
      vi.advanceTimersByTime(20);
    });
    expect(onChange).toHaveBeenCalledTimes(1); // a burst is one reload
  });
});

describe("useTablesChannel", () => {
  const AREA = "44444444-4444-4444-8444-444444444444";
  const event = { id: AREA, kind: "table", action: "moved" };
  const setupTables = (opts?: Parameters<typeof useTablesChannel>[2]) => {
    const onEvent = vi.fn();
    const hook = renderHook(() => useTablesChannel(TENANT, onEvent, opts), { wrapper });
    return { onEvent, ...hook };
  };

  it("joins the private channel tenant:<id>:tables and hands over the parsed event, debounced", async () => {
    const { onEvent } = setupTables();
    await flush();
    await flush();
    expect(h.channelFn).toHaveBeenLastCalledWith(`tenant:${TENANT}:tables`, {
      config: { private: true },
    });
    act(() => {
      h.onBroadcast!({ payload: { ...event, action: "created" } });
      h.onBroadcast!({ payload: event });
    });
    expect(onEvent).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(150));
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith(event); // the last of the burst
  });

  it.each([
    ["no payload", undefined],
    ["a string", "moved"],
    ["an unknown kind", { ...event, kind: "floor" }],
    ["an unknown action", { ...event, action: "restored" }],
    ["a non-uuid id", { ...event, id: "1" }],
    ["a missing id", { kind: "table", action: "moved" }],
  ])("ignores a malformed payload (%s)", async (_n, payload) => {
    const { onEvent } = setupTables();
    await flush();
    await flush();
    act(() => {
      h.onBroadcast!(payload === undefined ? undefined : { payload });
      vi.advanceTimersByTime(500);
    });
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("a bad payload does not cancel the reload a good one scheduled", async () => {
    const { onEvent } = setupTables();
    await flush();
    await flush();
    act(() => {
      h.onBroadcast!({ payload: event });
      h.onBroadcast!({ payload: { nope: 1 } });
      vi.advanceTimersByTime(200);
    });
    expect(onEvent).toHaveBeenCalledWith(event);
  });

  it("calls onSubscribed on (re)subscribe", async () => {
    const onSubscribed = vi.fn();
    setupTables({ onSubscribed });
    await flush();
    await flush();
    act(() => h.onStatus!("SUBSCRIBED"));
    expect(onSubscribed).toHaveBeenCalledTimes(1);
  });

  it("leaves the channel and drops a pending event on unmount", async () => {
    const { onEvent, unmount } = setupTables();
    await flush();
    await flush();
    act(() => h.onBroadcast!({ payload: event }));
    unmount();
    expect(h.removeChannel).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(500));
    expect(onEvent).not.toHaveBeenCalled();
  });
});
