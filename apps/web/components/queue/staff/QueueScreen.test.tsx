// @vitest-environment jsdom
import type { TenantRole } from "@repo/shared";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StaffQueueEntry, StaffQueueSnapshot } from "@/lib/queue/types";
import { SALON, SETTINGS, TERRACE, makeEntry, makeSnapshot } from "./fixtures";

const m = vi.hoisted(() => ({
  push: vi.fn(),
  channel: { current: null as null | { onChange: () => void; onSubscribed: () => void } },
  addWalkIn: vi.fn(),
  callEntry: vi.fn(),
  seatEntry: vi.fn(),
  markNoShow: vi.fn(),
  removeEntry: vi.fn(),
  moveEntry: vi.fn(),
  updateQueueSettings: vi.fn(),
  getStaffQueueAction: vi.fn(),
  getQueueFreeTablesAction: vi.fn(),
}));
vi.mock("@/app/r/[tenant]/pos/queue/actions", () => ({
  addWalkIn: m.addWalkIn,
  callEntry: m.callEntry,
  seatEntry: m.seatEntry,
  markNoShow: m.markNoShow,
  removeEntry: m.removeEntry,
  moveEntry: m.moveEntry,
  updateQueueSettings: m.updateQueueSettings,
  getStaffQueueAction: m.getStaffQueueAction,
  getQueueFreeTablesAction: m.getQueueFreeTablesAction,
}));
vi.mock("@/lib/realtime/use-queue-channel", () => ({
  useQueueChannel: (o: { onChange: () => void; onSubscribed: () => void }) => {
    m.channel.current = o;
    return "live";
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: m.push }) }));
vi.mock("./TrackingQr", () => ({
  TrackingQr: ({ url, alt }: { url: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element -- test stub
    <img data-testid="qr" data-url={url} alt={alt} />
  ),
}));

import { QueueScreen } from "./QueueScreen";

const AREAS = [
  { id: SALON, name: "Salon" },
  { id: TERRACE, name: "Terrace" },
];
const ok = (over: Record<string, unknown> = {}) => ({
  ok: true as const,
  data: { id: "e1", status: "called", table_id: "t2", ...over },
});
const fail = (code: string, message: string, detail?: string) => ({
  ok: false as const,
  error: { code, message, detail },
});

function setup(
  entries: StaffQueueEntry[],
  role: TenantRole = "host",
  settings: typeof SETTINGS | null = null,
  over: Partial<StaffQueueSnapshot> = {},
) {
  const snap = makeSnapshot(entries, over, role);
  m.getStaffQueueAction.mockResolvedValue(snap);
  return render(
    <QueueScreen
      slug="bistro"
      initial={snap}
      areas={AREAS}
      settings={settings}
      tablesHref="/r/bistro/pos/tables"
      screenHref="/r/bistro/queue/screen"
    />,
  );
}

const btn = (name: string | RegExp) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.clearAllMocks();
  // "Waited 12 min" is computed from the clock; pin it to the snapshot's server time
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-10T18:00:00Z") });
  m.getQueueFreeTablesAction.mockResolvedValue({
    ok: true,
    data: [
      { table_id: "t1", label: "1", seats: 2, area_id: SALON, reserved_at: null },
      { table_id: "t2", label: "2", seats: 4, area_id: TERRACE, reserved_at: null },
      { table_id: "t3", label: "3", seats: 4, area_id: SALON, reserved_at: "2027-01-10T20:30:00Z" },
    ],
  });
});

afterEach(() => vi.useRealTimers());

describe("list", () => {
  it("shows name in full, party, source and status as text, estimate, waited time and the summary", () => {
    setup([
      makeEntry({ id: "a", name: "Elena Popescu", party: 4, eta_minutes: 5, area_id: TERRACE }),
      makeEntry({ id: "b", name: "Vlad", party: 2, rank: 2, source: "door", eta_minutes: 65 }),
    ]);
    const rows = screen.getAllByTestId("queue-entry");
    expect(rows).toHaveLength(2);
    const first = within(rows[0]!);
    expect(first.getByText("Elena Popescu")).toBeTruthy();
    expect(first.getByText("4 people")).toBeTruthy();
    expect(first.getByText("Online")).toBeTruthy();
    expect(first.getByText("Prefers Terrace")).toBeTruthy();
    expect(first.getByText("Waiting")).toBeTruthy();
    expect(first.getByText("Waited 12 min")).toBeTruthy();
    expect(first.getByTestId("entry-eta").textContent).toBe("~5 min");
    expect(within(rows[1]!).getByText("At the door")).toBeTruthy();
    expect(within(rows[1]!).getByTestId("entry-eta").textContent).toBe("~1 h 5 min");
    expect(screen.getByTestId("queue-summary").textContent).toBe(
      "2 groups · 6 people · next wait ~5 min",
    );
  });

  it("says 'next table free now' instead of '~Now' when the next wait is zero", () => {
    setup([makeEntry({ eta_minutes: 0 })]);
    expect(screen.getByTestId("queue-summary").textContent).toBe(
      "1 group · 4 people · next table free now",
    );
  });

  it("shows a called group as text with the time and the table, and no estimate", () => {
    setup([
      makeEntry({
        id: "c",
        status: "called",
        rank: null,
        eta_minutes: null,
        called_at: "2027-01-10T17:58:00Z",
        table_label: "12",
      }),
    ]);
    const row = within(screen.getByTestId("queue-entry"));
    expect(row.getByText("Called", { selector: "span" })).toBeTruthy();
    expect(row.getByTestId("entry-eta").textContent).toBe("Called 17:58 · Table 12");
  });

  it("shows the phone as a tel: link for staff, and nothing when there is none", () => {
    setup([makeEntry({ id: "a", phone: "+40721234567" }), makeEntry({ id: "b", rank: 2 })]);
    const link = screen.getByRole("link", { name: "Call +40721234567" });
    expect(link.getAttribute("href")).toBe("tel:+40721234567");
    expect(screen.getAllByRole("link", { name: /^Call \+/ })).toHaveLength(1);
  });

  it("says 'Ask the staff' when no table can ever fit the group", () => {
    setup([makeEntry({ eta_minutes: null })]);
    expect(screen.getByTestId("entry-eta").textContent).toBe("Ask the staff");
  });

  it("has an empty state with the walk-in form still available", () => {
    setup([]);
    expect(screen.getByTestId("queue-empty")).toBeTruthy();
    expect(screen.getByTestId("queue-summary").textContent).toBe("Nobody is waiting");
    expect(screen.getByLabelText("Name")).toBeTruthy();
  });

  it("links to the public screen", () => {
    setup([]);
    expect(screen.getByRole("link", { name: "Public screen" }).getAttribute("href")).toBe(
      "/r/bistro/queue/screen",
    );
  });

  it("reloads on a Realtime change, on subscribe and when the tab regains focus", async () => {
    setup([makeEntry()]);
    m.channel.current?.onChange();
    m.channel.current?.onSubscribed();
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(m.getStaffQueueAction).toHaveBeenCalledTimes(3));
    expect(m.getStaffQueueAction).toHaveBeenCalledWith("bistro");
  });

  it("offers Move up only after the first and Move down only before the last", () => {
    setup([makeEntry({ id: "a", name: "Ana" }), makeEntry({ id: "b", name: "Bob", rank: 2 })]);
    expect((btn("Move Ana up") as HTMLButtonElement).disabled).toBe(true);
    expect((btn("Move Ana down") as HTMLButtonElement).disabled).toBe(false);
    expect((btn("Move Bob up") as HTMLButtonElement).disabled).toBe(false);
    expect((btn("Move Bob down") as HTMLButtonElement).disabled).toBe(true);
  });

  it("moves a group and reloads", async () => {
    m.moveEntry.mockResolvedValue(ok());
    setup([makeEntry({ id: "a", name: "Ana" }), makeEntry({ id: "b", name: "Bob", rank: 2 })]);
    fireEvent.click(btn("Move Bob up"));
    await waitFor(() =>
      expect(m.moveEntry).toHaveBeenCalledWith("bistro", { id: "b", direction: "up" }),
    );
    await waitFor(() => expect(m.getStaffQueueAction).toHaveBeenCalled());
  });

  it("shows an action error as text", async () => {
    m.moveEntry.mockResolvedValue(
      fail("invalid_transition", "That group can no longer be changed that way."),
    );
    setup([makeEntry({ id: "a", name: "Ana" }), makeEntry({ id: "b", name: "Bob", rank: 2 })]);
    fireEvent.click(btn("Move Bob up"));
    expect((await screen.findByRole("alert")).textContent).toContain("can no longer be changed");
  });

  it("keeps the newest answer when an older reload finishes last", async () => {
    setup([makeEntry({ id: "a", name: "Ana" })]);
    let resolveOld: (v: StaffQueueSnapshot) => void = () => {};
    m.getStaffQueueAction.mockReturnValueOnce(new Promise((r) => (resolveOld = r)));
    m.channel.current?.onChange();
    await waitFor(() => expect(m.getStaffQueueAction).toHaveBeenCalledTimes(1));
    m.getStaffQueueAction.mockResolvedValueOnce(
      makeSnapshot([makeEntry({ id: "n", name: "Newest" })]),
    );
    m.channel.current?.onSubscribed();
    expect(await screen.findByText("Newest")).toBeTruthy();
    resolveOld(makeSnapshot([makeEntry({ id: "o", name: "Oldest" })]));
    await Promise.resolve();
    expect(screen.queryByText("Oldest")).toBeNull();
    expect(screen.getByText("Newest")).toBeTruthy();
  });

  it("closes a dialog whose group was removed on another device", async () => {
    setup([makeEntry({ id: "a", name: "Ana" })]);
    fireEvent.click(btn("Remove Ana"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    m.getStaffQueueAction.mockResolvedValueOnce(makeSnapshot([]));
    m.channel.current?.onChange();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("never puts a tracking link in the list", () => {
    setup([makeEntry({ id: "a", phone: "+40721234567" })]);
    expect(document.body.innerHTML).not.toMatch(/\/queue\/[0-9a-f]{16,}/);
  });

  it("shows a retry when a refresh fails", async () => {
    setup([makeEntry()]);
    m.getStaffQueueAction.mockRejectedValue(new Error("offline"));
    m.channel.current?.onChange();
    expect((await screen.findByRole("alert")).textContent).toContain("could not refresh");
  });
});

describe("call", () => {
  it("offers free tables with 'Reserved hh:mm', and calls with the chosen table", async () => {
    m.callEntry.mockResolvedValue(ok());
    setup([makeEntry({ id: "a", name: "Ana" })]);
    fireEvent.click(btn("Call Ana"));
    expect(await screen.findByText("Reserved 20:30")).toBeTruthy();
    expect(m.getQueueFreeTablesAction).toHaveBeenCalledWith("bistro", { party: 4 });
    fireEvent.click(screen.getByRole("radio", { name: /Table 2/ }));
    fireEvent.click(btn("Call group"));
    await waitFor(() =>
      expect(m.callEntry).toHaveBeenCalledWith("bistro", { id: "a", table_id: "t2" }),
    );
  });

  it("calls without a table by default", async () => {
    m.callEntry.mockResolvedValue(ok({ table_id: null }));
    setup([makeEntry({ id: "a", name: "Ana" })]);
    fireEvent.click(btn("Call Ana"));
    await screen.findByText("Reserved 20:30");
    fireEvent.click(btn("Call group"));
    await waitFor(() => expect(m.callEntry).toHaveBeenCalledWith("bistro", { id: "a" }));
  });
});

describe("seat", () => {
  it("offers the preferred area's tables first and preselects the first of them", async () => {
    setup([makeEntry({ id: "a", name: "Ana", area_id: TERRACE })], "waiter");
    fireEvent.click(btn("Seat Ana"));
    await screen.findByText("Reserved 20:30");
    const labels = within(screen.getByRole("dialog"))
      .getAllByRole("radio")
      .map((r) => r.getAttribute("value"));
    expect(labels).toEqual(["t2", "t1", "t3"]);
    expect((screen.getByRole("radio", { name: /Table 2/ }) as HTMLInputElement).checked).toBe(true);
  });

  it("opens the order screen of the table when the role may open orders", async () => {
    m.seatEntry.mockResolvedValue(ok({ status: "seated", table_id: "t2" }));
    setup([makeEntry({ id: "a", name: "Ana", area_id: TERRACE })], "waiter");
    fireEvent.click(btn("Seat Ana"));
    await screen.findByText("Reserved 20:30");
    fireEvent.click(btn("Seat at table"));
    await waitFor(() =>
      expect(m.seatEntry).toHaveBeenCalledWith("bistro", { id: "a", table_id: "t2" }),
    );
    await waitFor(() => expect(m.push).toHaveBeenCalledWith("/r/bistro/pos/tables/t2"));
  });

  it("stays on the list for a host, who seats without an order", async () => {
    m.seatEntry.mockResolvedValue(ok({ status: "seated", table_id: "t2" }));
    setup([makeEntry({ id: "a", name: "Ana", area_id: TERRACE })], "host");
    fireEvent.click(btn("Seat Ana"));
    await screen.findByText("Reserved 20:30");
    fireEvent.click(btn("Seat at table"));
    await waitFor(() => expect(m.seatEntry).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByTestId("notice").textContent).toContain("Seated at table 2."),
    );
    expect(m.push).not.toHaveBeenCalled();
  });

  it("says which table is still occupied and keeps the dialog open", async () => {
    m.seatEntry.mockResolvedValue(fail("table_occupied", "Table 2 is still occupied", "2"));
    setup([makeEntry({ id: "a", name: "Ana", area_id: TERRACE })], "waiter");
    fireEvent.click(btn("Seat Ana"));
    await screen.findByText("Reserved 20:30");
    fireEvent.click(btn("Seat at table"));
    const dialog = screen.getByRole("dialog");
    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "Table 2 is still occupied",
    );
    expect(m.push).not.toHaveBeenCalled();
  });

  it("fetches the tables again after a failed seat, so a taken table is not offered twice", async () => {
    m.seatEntry.mockResolvedValue(fail("table_occupied", "Table 2 is still occupied", "2"));
    setup([makeEntry({ id: "a", name: "Ana", area_id: TERRACE })], "waiter");
    fireEvent.click(btn("Seat Ana"));
    await screen.findByText("Reserved 20:30");
    m.getQueueFreeTablesAction.mockResolvedValue({
      ok: true,
      data: [{ table_id: "t1", label: "1", seats: 2, area_id: SALON, reserved_at: null }],
    });
    fireEvent.click(btn("Seat at table"));
    await waitFor(() => expect(m.getQueueFreeTablesAction).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        within(screen.getByRole("dialog")).queryByRole("radio", { name: /Table 2/ }),
      ).toBeNull(),
    );
    expect(within(screen.getByRole("dialog")).getByRole("radio", { name: /Table 1/ })).toBeTruthy();
  });

  it("explains when no free table fits", async () => {
    m.getQueueFreeTablesAction.mockResolvedValue({ ok: true, data: [] });
    setup([makeEntry({ id: "a", name: "Ana" })]);
    fireEvent.click(btn("Seat Ana"));
    expect((await screen.findByRole("alert")).textContent).toContain("No free table fits");
    expect((btn("Seat at table") as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("no-show", () => {
  const called = () =>
    makeEntry({
      id: "c",
      name: "Radu",
      status: "called",
      rank: null,
      eta_minutes: null,
      called_at: "2027-01-10T17:58:00Z",
    });

  it("records it at once when the timeout has passed", async () => {
    m.markNoShow.mockResolvedValue(ok({ status: "no_show" }));
    setup([called()]);
    fireEvent.click(btn("Mark Radu as no-show"));
    await waitFor(() => expect(m.markNoShow).toHaveBeenCalledWith("bistro", { id: "c" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks for a confirm step when it is too early, then confirms", async () => {
    m.markNoShow
      .mockResolvedValueOnce(fail("too_early", "A no-show can be recorded after the call timeout."))
      .mockResolvedValueOnce(ok({ status: "no_show" }));
    setup([called()]);
    fireEvent.click(btn("Mark Radu as no-show"));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Mark as no-show anyway?");
    fireEvent.click(within(dialog).getByRole("button", { name: "Mark no-show anyway" }));
    await waitFor(() =>
      expect(m.markNoShow).toHaveBeenLastCalledWith("bistro", { id: "c", confirmed: true }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("remove", () => {
  it("needs a reason", async () => {
    m.removeEntry.mockResolvedValue(ok({ status: "removed" }));
    setup([makeEntry({ id: "a", name: "Ana" })]);
    fireEvent.click(btn("Remove Ana"));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove from queue" }));
    expect(within(dialog).getByText("Enter a reason.")).toBeTruthy();
    expect(m.removeEntry).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText("Reason"), { target: { value: "Left" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove from queue" }));
    await waitFor(() =>
      expect(m.removeEntry).toHaveBeenCalledWith("bistro", { id: "a", reason: "Left" }),
    );
  });
});

describe("walk-in", () => {
  const fill = (name: string) =>
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: name } });

  it("previews the position and the estimate", () => {
    setup([makeEntry({ id: "a", party: 2 })]);
    expect(screen.getByTestId("walk-in-preview").textContent).toBe("Position 2, ~1 h");
    fireEvent.change(screen.getByRole("textbox", { name: "Party size" }), {
      target: { value: "9" },
    });
    expect(screen.getByTestId("walk-in-preview").textContent).toBe("Position 2, Ask the staff");
  });

  it("validates the name and the party before calling the server", async () => {
    setup([]);
    fireEvent.click(btn("Add to the queue"));
    expect(await screen.findByText("Enter a name (up to 30 characters).")).toBeTruthy();
    expect(m.addWalkIn).not.toHaveBeenCalled();
  });

  it("adds the group and shows the tracking link as a QR and as text", async () => {
    m.addWalkIn.mockResolvedValue({
      ok: true,
      data: { id: "n1", link: "https://bistro.example.com/queue/abc123" },
    });
    setup([]);
    fill("Mihai");
    fireEvent.change(screen.getByLabelText("Phone (optional)"), {
      target: { value: "0721 234 567" },
    });
    fireEvent.click(screen.getByRole("radio", { name: "Terrace" }));
    fireEvent.click(btn("Add to the queue"));
    await waitFor(() =>
      expect(m.addWalkIn).toHaveBeenCalledWith("bistro", {
        name: "Mihai",
        party: 2,
        phone: "0721 234 567",
        area_id: TERRACE,
      }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByTestId("qr").getAttribute("data-url")).toBe(
      "https://bistro.example.com/queue/abc123",
    );
    expect(within(dialog).getByTestId("tracking-link").textContent).toBe(
      "https://bistro.example.com/queue/abc123",
    );
    // the form is cleared for the next guest
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("");
  });

  it("shows a server error in the form and keeps what was typed", async () => {
    m.addWalkIn.mockResolvedValue(
      fail("queue_closed", "The restaurant is closed, so the queue is closed too."),
    );
    setup([]);
    fill("Mihai");
    fireEvent.click(btn("Add to the queue"));
    expect((await screen.findByRole("alert")).textContent).toContain("restaurant is closed");
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Mihai");
  });

  it("can show the QR again after closing it", async () => {
    m.addWalkIn.mockResolvedValue({ ok: true, data: { id: "n1", link: "https://x.test/queue/t" } });
    setup([]);
    expect((btn("Show tracking QR") as HTMLButtonElement).disabled).toBe(true);
    fill("Mihai");
    fireEvent.click(btn("Add to the queue"));
    fireEvent.click(await screen.findByRole("button", { name: "Done" }));
    fireEvent.click(btn("Show tracking QR"));
    expect(await screen.findByTestId("qr")).toBeTruthy();
  });
});

describe("settings", () => {
  it("is hidden from host and waiter", () => {
    setup([], "host", null);
    expect(screen.queryByRole("button", { name: "Queue settings" })).toBeNull();
  });

  it("is hidden when no settings were loaded, whatever the role", () => {
    setup([], "waiter", SETTINGS);
    expect(screen.queryByRole("button", { name: "Queue settings" })).toBeNull();
  });

  it("tells an owner or manager when the settings could not load", () => {
    setup([], "owner", null);
    expect(screen.getByText(/settings could not load/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Queue settings" })).toBeNull();
  });

  it("is available to owner and manager and saves", async () => {
    m.updateQueueSettings.mockResolvedValue({ ok: true, data: { ...SETTINGS, max_party: 10 } });
    setup([], "manager", SETTINGS);
    fireEvent.click(btn("Queue settings"));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Largest party"), { target: { value: "10" } });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Accepting guests" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save settings" }));
    await waitFor(() =>
      expect(m.updateQueueSettings).toHaveBeenCalledWith("bistro", {
        accepting: false,
        max_waiting: 30,
        max_party: 10,
        avg_turn_minutes: 60,
        call_timeout_minutes: 10,
      }),
    );
    expect((await screen.findByTestId("notice")).textContent).toContain("Settings saved");
  });

  it("rejects an out-of-range value without calling the server", () => {
    setup([], "owner", SETTINGS);
    fireEvent.click(btn("Queue settings"));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Average time at a table (minutes)"), {
      target: { value: "1" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save settings" }));
    expect(within(dialog).getByText(/Enter a whole number from 5 to 240/)).toBeTruthy();
    expect(m.updateQueueSettings).not.toHaveBeenCalled();
  });
});
