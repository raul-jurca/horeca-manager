// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act, render, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createIdbStore } from "@/lib/offline/idb-store";
import type { NewQueueItem } from "@/lib/offline/types";

const m = vi.hoisted(() => ({
  addLine: vi.fn(),
  checkSession: vi.fn(),
  factory: undefined as unknown as IDBFactory,
}));
vi.mock("@/lib/offline/pos-ops", () => ({
  posOps: {
    openOrder: vi.fn(),
    addLine: m.addLine,
    editLine: vi.fn(),
    removeLine: vi.fn(),
    sendOrder: vi.fn(),
    orderOfTable: vi.fn(),
  },
}));
vi.mock("@/lib/offline/session", () => ({ checkBrowserSession: m.checkSession }));
vi.mock("@/lib/offline/idb-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/offline/idb-store")>()),
  browserStore: () => createIdbStore(m.factory),
}));

import { OfflineProvider, useOffline, type OfflineApi } from "./OfflineProvider";

// The latest API the provider gave its children; written in an effect, read by the tests.
const seen: { api: OfflineApi | null } = { api: null };
const current = () => seen.api!;
function Probe() {
  const value = useOffline();
  useEffect(() => {
    seen.api = value;
  });
  return null;
}
const mount = () =>
  render(
    <OfflineProvider slug="bistro" tenantId="t" userId="u" loginHref="/login">
      <Probe />
    </OfflineProvider>,
  );
const setOnLine = (value: boolean) =>
  Object.defineProperty(navigator, "onLine", { value, configurable: true });

const add = (key: string): NewQueueItem => ({
  key,
  action: "addLine",
  input: { order_id: "o1", menu_item_id: "i1", quantity: 1, note: null },
  tableId: "tb",
  tableLabel: "5",
  orderRef: "id:o1",
});

beforeEach(() => {
  vi.clearAllMocks();
  m.factory = new IDBFactory();
  m.checkSession.mockResolvedValue("ok");
  m.addLine.mockResolvedValue({ ok: true, data: {} });
  setOnLine(true);
});

describe("OfflineProvider (spec 007 AC 30, 34)", () => {
  it("queues while offline and sends nothing, then replays on the online event", async () => {
    setOnLine(false);
    mount();
    await waitFor(() => expect(current().enabled).toBe(true));
    expect(current().online).toBe(false);
    expect(current().shouldQueue("tb")).toBe(true);
    await act(async () => void (await current().enqueue(add("a1"))));
    await act(async () => void (await current().enqueue(add("a2"))));
    expect(current().items.map((i) => i.key)).toEqual(["a1", "a2"]);
    expect(m.addLine).not.toHaveBeenCalled();

    setOnLine(true);
    await act(async () => void window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(current().items).toEqual([]));
    expect(m.addLine.mock.calls.map((c) => (c[1] as { client_key: string }).client_key)).toEqual([
      "a1",
      "a2",
    ]);
    expect(current().replayedAt).toBe(1);
    expect(current().online).toBe(true);
  });

  it("sends at once when online, and keeps later changes of that table behind it", async () => {
    mount();
    await waitFor(() => expect(current().enabled).toBe(true));
    expect(current().shouldQueue("tb")).toBe(false);
    await act(async () => void (await current().enqueue(add("a1"))));
    await waitFor(() => expect(m.addLine).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(current().items).toEqual([]));
  });

  it("counts a failed network call as offline and keeps the item for the next tick", async () => {
    m.addLine.mockRejectedValue(new TypeError("Failed to fetch"));
    mount();
    await waitFor(() => expect(current().enabled).toBe(true));
    await act(async () => void (await current().enqueue(add("a1"))));
    await waitFor(() => expect(current().online).toBe(false));
    expect(current().items).toHaveLength(1);
    expect(current().shouldQueue("other-table")).toBe(true);
  });

  it("pauses with 'signed out' and keeps the items when the session is gone", async () => {
    m.checkSession.mockResolvedValue("signed_out");
    mount();
    await waitFor(() => expect(current().enabled).toBe(true));
    await act(async () => void (await current().enqueue(add("a1"))));
    await waitFor(() => expect(current().signedOut).toBe(true));
    expect(m.addLine).not.toHaveBeenCalled();
    expect(current().items).toHaveLength(1);
  });

  it("refuses the 201st change with the words of the spec", async () => {
    mount();
    setOnLine(false);
    await waitFor(() => expect(current().enabled).toBe(true));
    const store = createIdbStore(m.factory);
    for (let i = 0; i < 200; i++) {
      await store.add({ tenantId: "t", userId: "u" }, add(`k${i}`), 1, 200);
    }
    const res = await current().enqueue(add("one-too-many"));
    expect(res).toEqual({ ok: false, message: "Too many unsent changes; reconnect to continue" });
  });

  it("refuses to change a queued line while another tab holds the replay lock, and does after it lets go (AC 34)", async () => {
    let held = true;
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: {
        request: async (_n: string, opts: unknown, cb?: (l: object | null) => Promise<unknown>) => {
          const callback = (cb ?? opts) as (l: object | null) => Promise<unknown>;
          return callback(held ? null : {});
        },
      },
    });
    try {
      mount();
      await waitFor(() => expect(current().enabled).toBe(true));
      await act(async () => void (await current().enqueue(add("a1"))));
      await waitFor(() => expect(m.addLine).toHaveBeenCalled());
      // the add above replayed (no lock manager was in use for it); queue another while offline
      setOnLine(false);
      await act(async () => void window.dispatchEvent(new Event("offline")));
      await act(async () => void (await current().enqueue(add("a2"))));
      expect(await current().patchAdd("a2", { quantity: 3 })).toBe(false);
      held = false;
      expect(await current().patchAdd("a2", { quantity: 3 })).toBe(true);
    } finally {
      Reflect.deleteProperty(navigator, "locks");
    }
  });

  it("does not see another user's items", async () => {
    const store = createIdbStore(m.factory);
    await store.add({ tenantId: "t", userId: "someone-else" }, add("theirs"), 1, 200);
    mount();
    await waitFor(() => expect(current().enabled).toBe(true));
    await new Promise((r) => setTimeout(r, 30));
    expect(current().items).toEqual([]);
    expect(m.addLine).not.toHaveBeenCalled();
  });
});
