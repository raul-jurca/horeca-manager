import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { debounce, emitTenantChange, onTenantChange, tenantChannelName } from "./channel";
import { clockOffset, elapsedSince, serverNow } from "./clock";

describe("clockOffset", () => {
  it("is server minus client", () => {
    expect(clockOffset("2026-12-24T10:00:05.000Z", Date.parse("2026-12-24T10:00:00.000Z"))).toBe(
      5000,
    );
    expect(clockOffset("2026-12-24T10:00:00.000Z", new Date("2026-12-24T10:00:03.000Z"))).toBe(
      -3000,
    );
  });

  it("is zero for an unparsable time", () => {
    expect(clockOffset("garbage", 1)).toBe(0);
  });

  it("corrects a skewed client clock", () => {
    const server = Date.parse("2026-12-24T22:00:00.000Z"); // Bucharest midnight crossing is irrelevant: UTC instants
    const clientNow = server - 90_000; // client 90 s behind
    const offset = clockOffset(new Date(server), clientNow);
    expect(serverNow(offset, clientNow)).toBe(server);
    expect(elapsedSince("2026-12-24T21:55:00.000Z", offset, clientNow)).toBe(300_000);
  });

  it("never reports negative elapsed time", () => {
    expect(
      elapsedSince("2026-12-24T23:00:00.000Z", 0, Date.parse("2026-12-24T22:00:00.000Z")),
    ).toBe(0);
    expect(elapsedSince("nope", 0, 1)).toBe(0);
  });
});

describe("tenantChannelName", () => {
  it("builds tenant:<id>:<topic>", () => {
    expect(tenantChannelName("11111111-1111-4111-8111-111111111111", "orders")).toBe(
      "tenant:11111111-1111-4111-8111-111111111111:orders",
    );
  });
  it("rejects a non-uuid tenant id", () => {
    expect(() => tenantChannelName("a:b", "orders")).toThrow();
  });
});

describe("debounce", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("merges a burst into one trailing call", () => {
    const fn = vi.fn();
    const d = debounce(fn, 150);
    d();
    vi.advanceTimersByTime(100);
    d();
    vi.advanceTimersByTime(100);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(50);
    expect(fn).toHaveBeenCalledTimes(1);
    d();
    vi.advanceTimersByTime(150);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("cancel drops a pending call", () => {
    const fn = vi.fn();
    const d = debounce(fn, 150);
    d();
    d.cancel();
    vi.advanceTimersByTime(1000);
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("reservations topic (spec 004)", () => {
  it("names the channel tenant:<id>:reservations", () => {
    expect(tenantChannelName("11111111-1111-4111-8111-111111111111", "reservations")).toBe(
      "tenant:11111111-1111-4111-8111-111111111111:reservations",
    );
  });
});

describe("queue topic (spec 005)", () => {
  it("names the channel tenant:<id>:queue", () => {
    expect(tenantChannelName("11111111-1111-4111-8111-111111111111", "queue")).toBe(
      "tenant:11111111-1111-4111-8111-111111111111:queue",
    );
  });
  it("rejects a non-uuid tenant id", () => {
    expect(() => tenantChannelName("bistro", "queue")).toThrow();
  });
});

describe("tenant change announcements (spec 008: one subscriber per topic, a listener for the rest)", () => {
  beforeEach(() => vi.stubGlobal("window", new EventTarget()));
  afterEach(() => vi.unstubAllGlobals());

  it("calls a listener of the topic, not of another", () => {
    const orders = vi.fn();
    const queue = vi.fn();
    const offOrders = onTenantChange("orders", orders);
    const offQueue = onTenantChange("queue", queue);
    emitTenantChange("orders");
    expect(orders).toHaveBeenCalledTimes(1);
    expect(queue).not.toHaveBeenCalled();
    offOrders();
    offQueue();
  });

  it("stops after unsubscribe", () => {
    const cb = vi.fn();
    onTenantChange("orders", cb)();
    emitTenantChange("orders");
    expect(cb).not.toHaveBeenCalled();
  });
});

describe("tenant change announcements on the server", () => {
  it("do nothing without a window", () => {
    expect(() => emitTenantChange("orders")).not.toThrow();
    expect(onTenantChange("orders", vi.fn())()).toBeUndefined();
  });
});
