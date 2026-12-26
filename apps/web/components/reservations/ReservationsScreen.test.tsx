// @vitest-environment jsdom
import type { TenantRole } from "@repo/shared";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addDays, formatDayLabel } from "@/lib/domain/reservations/staff-view";
import type { StaffDaySnapshot, StaffWriteData } from "@/lib/reservations/types";
import { makeMessage, makeRow, makeSnapshot } from "./fixtures";

const m = vi.hoisted(() => ({
  push: vi.fn(),
  tablesChannel: { current: null as null | (() => void) },
  channel: { current: null as null | { onChange: () => void; onSubscribed: () => void } },
  getStaffDayAction: vi.fn(),
  confirmReservation: vi.fn(),
  declineReservation: vi.fn(),
  assignReservationTable: vi.fn(),
  changeReservation: vi.fn(),
  markArrived: vi.fn(),
  markNoShow: vi.fn(),
  cancelReservation: vi.fn(),
  eraseReservationGuest: vi.fn(),
  createStaffBooking: vi.fn(),
  updateReservationSettings: vi.fn(),
  getFreeTablesAction: vi.fn(),
  getStaffAvailabilityAction: vi.fn(),
}));
vi.mock("@/app/r/[tenant]/pos/reservations/actions", () => ({
  getStaffDayAction: m.getStaffDayAction,
  confirmReservation: m.confirmReservation,
  declineReservation: m.declineReservation,
  assignReservationTable: m.assignReservationTable,
  changeReservation: m.changeReservation,
  markArrived: m.markArrived,
  markNoShow: m.markNoShow,
  cancelReservation: m.cancelReservation,
  eraseReservationGuest: m.eraseReservationGuest,
  createStaffBooking: m.createStaffBooking,
  updateReservationSettings: m.updateReservationSettings,
  getFreeTablesAction: m.getFreeTablesAction,
  getStaffAvailabilityAction: m.getStaffAvailabilityAction,
}));
vi.mock("@/lib/realtime/use-reservations-channel", () => ({
  useReservationsChannel: (o: { onChange: () => void; onSubscribed: () => void }) => {
    m.channel.current = o;
    return "live";
  },
}));
vi.mock("@/lib/realtime/use-tables-channel", () => ({
  useTablesChannel: (_tenantId: string, onEvent: () => void) => {
    m.tablesChannel.current = onEvent;
    return "live";
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: m.push }) }));

import { ReservationsScreen } from "./ReservationsScreen";

const written = (over: Partial<StaffWriteData> = {}) => ({
  ok: true as const,
  data: {
    id: "r1",
    status: "booked" as const,
    table_id: "t1",
    starts_at: new Date().toISOString(),
    messageNotSent: null,
    ...over,
  },
});

function setup(snapshot: StaffDaySnapshot) {
  m.getStaffDayAction.mockResolvedValue(snapshot);
  return render(
    <ReservationsScreen slug="bistro" initial={snapshot} tablesHref="/r/bistro/pos/tables" />,
  );
}

const open = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`Open booking of ${name}`) }));
const detail = () => within(screen.getByTestId("detail-panel"));

beforeEach(() => {
  vi.clearAllMocks();
  m.getFreeTablesAction.mockResolvedValue({
    ok: true,
    data: [
      { table_id: "t1", label: "T1", seats: 4 },
      { table_id: "t2", label: "T2", seats: 6 },
    ],
  });
  m.getStaffAvailabilityAction.mockResolvedValue({ ok: true, data: [] });
});

describe("sections", () => {
  it("lists the day with time, name, party, status as text, table or 'No table', and the note", () => {
    setup(
      makeSnapshot({
        reservations: [
          makeRow({ id: "a", name: "Ionescu", note: "Window table", table_id: "t1" }),
          makeRow({ id: "b", name: "Pop", status: "requested", table_id: null, party: 8 }),
        ],
      }),
    );
    const rows = screen.getAllByTestId("booking-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("Ionescu");
    expect(rows[0]!.textContent).toContain("4 guests");
    expect(rows[0]!.textContent).toContain("Booked");
    expect(rows[0]!.textContent).toContain("Table T1");
    expect(rows[0]!.textContent).toContain("Window table");
    expect(rows[1]!.textContent).toContain("To confirm");
    expect(rows[1]!.textContent).toContain("No table");
    expect(rows[0]!.querySelector("svg")).not.toBeNull(); // status has an icon too
  });

  it("shows the empty states", () => {
    setup(makeSnapshot());
    expect(screen.getByText("No bookings for this day.")).toBeTruthy();
    expect(screen.getByText("Nothing to confirm.")).toBeTruthy();
    expect(screen.getByText("No unsent messages.")).toBeTruthy();
  });

  it("'To confirm' lists requests with Confirm and Decline", () => {
    setup(
      makeSnapshot({
        toConfirm: [
          makeRow({ id: "q", name: "Dumitrescu", status: "requested", table_id: null, party: 8 }),
        ],
      }),
    );
    const card = within(screen.getByTestId("request-card"));
    expect(card.getByText(/Dumitrescu/)).toBeTruthy();
    expect(card.getByRole("button", { name: "Confirm" })).toBeTruthy();
    expect(card.getByRole("button", { name: "Decline" })).toBeTruthy();
  });

  it("'Messages' lists unsent rows in the order given, status as text, with a way to call", () => {
    setup(
      makeSnapshot({
        messages: [
          makeMessage({ id: "1", status: "held" }),
          makeMessage({ id: "2", status: "failed", template: "reservation_cancelled" }),
          makeMessage({ id: "3", status: "queued" }),
          makeMessage({ id: "4", status: "sending" }),
        ],
      }),
    );
    const rows = screen.getAllByTestId("message-row");
    expect(rows.map((r) => r.dataset.status)).toEqual(["held", "failed", "queued", "sending"]);
    expect(rows[0]!.textContent).toContain("Held");
    expect(rows[1]!.textContent).toContain("Failed");
    expect(rows[1]!.textContent).toContain("Cancellation");
    expect(within(rows[0]!).getByRole("link").getAttribute("href")).toBe("tel:+40721000111");
  });
});

describe("settings by role", () => {
  it.each<[TenantRole, boolean]>([
    ["owner", true],
    ["manager", true],
    ["waiter", false],
    ["host", false],
  ])("%s sees the settings button: %s", (role, visible) => {
    setup(makeSnapshot({ role }));
    expect(screen.queryByRole("button", { name: "Settings" }) !== null).toBe(visible);
  });

  it("saves valid settings and shows validation for invalid ones", async () => {
    setup(makeSnapshot({ role: "manager" }));
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText(/Booking length/), { target: { value: "5" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save settings" }));
    expect(dialog.getByText(/Enter a whole number from 30 to 300/)).toBeTruthy();
    expect(m.updateReservationSettings).not.toHaveBeenCalled();

    m.updateReservationSettings.mockResolvedValue({ ok: true, data: {} });
    fireEvent.change(dialog.getByLabelText(/Booking length/), { target: { value: "90" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save settings" }));
    await waitFor(() => expect(m.updateReservationSettings).toHaveBeenCalledTimes(1));
    expect(m.updateReservationSettings).toHaveBeenCalledWith("bistro", {
      duration: 90,
      min_lead: 60,
      horizon_days: 14,
      max_party: 8,
      auto_confirm_max: 6,
      accepting: true,
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("Settings saved.")).toBeTruthy();
  });
});

describe("actions by status", () => {
  const names = () =>
    within(screen.getByTestId("detail-panel"))
      .getAllByRole("button")
      // a PendingButton also holds its (hidden) pending label
      .map((b) => b.textContent?.replace("Saving…", ""));

  it("a booked booking: Arrived, Change table, Change time, No-show, Cancel", () => {
    setup(makeSnapshot({ reservations: [makeRow()] }));
    open("Ionescu");
    expect(names().filter(Boolean)).toEqual([
      "Arrived",
      "Change table",
      "Change time",
      "No-show",
      "Cancel",
    ]);
    expect(
      detail()
        .getByRole("link", { name: /Call \+40721000111/ })
        .getAttribute("href"),
    ).toBe("tel:+40721000111");
  });

  it("a request: Confirm, Change time, Decline, Cancel", () => {
    setup(makeSnapshot({ toConfirm: [makeRow({ status: "requested", table_id: null })] }));
    open("Ionescu");
    expect(names().filter(Boolean)).toEqual(["Confirm", "Change time", "Decline", "Cancel"]);
  });

  it.each(["seated", "cancelled", "declined", "no_show"] as const)(
    "%s has no actions",
    (status) => {
      setup(makeSnapshot({ reservations: [makeRow({ status })] }));
      open("Ionescu");
      expect(names().filter((n) => n && n !== "Close")).toEqual([]);
    },
  );
});

describe("arrived", () => {
  it("opens the table in /pos for a waiter", async () => {
    m.markArrived.mockResolvedValue(written({ status: "seated", table_id: "t1" }));
    setup(makeSnapshot({ reservations: [makeRow()] }));
    open("Ionescu");
    fireEvent.click(detail().getByRole("button", { name: "Arrived" }));
    await waitFor(() => expect(m.push).toHaveBeenCalledWith("/r/bistro/pos/tables/t1"));
    expect(m.markArrived).toHaveBeenCalledWith("bistro", { id: "r1" });
  });

  it("for a host only seats the booking and says a waiter opens the order", async () => {
    m.markArrived.mockResolvedValue(written({ status: "seated", table_id: "t1" }));
    setup(makeSnapshot({ role: "host", reservations: [makeRow()] }));
    open("Ionescu");
    fireEvent.click(detail().getByRole("button", { name: "Arrived" }));
    await screen.findByText(/Seated at table T1. A waiter opens the order/);
    expect(m.push).not.toHaveBeenCalled();
  });

  it("table_occupied: says the table is still occupied and offers Change table", async () => {
    m.markArrived.mockResolvedValue({
      ok: false,
      error: { code: "table_occupied", message: "Table T1 is still occupied", detail: "T1" },
    });
    setup(makeSnapshot({ reservations: [makeRow()] }));
    open("Ionescu");
    fireEvent.click(detail().getByRole("button", { name: "Arrived" }));
    expect((await detail().findByRole("alert")).textContent).toContain(
      "Table T1 is still occupied",
    );
    expect(m.push).not.toHaveBeenCalled();
    fireEvent.click(detail().getByRole("button", { name: "Change table" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(await screen.findByText("Change table", { selector: "h2" })).toBeTruthy();
  });
});

describe("no-show", () => {
  it("is refused before start + 15 minutes, without asking the server", () => {
    setup(makeSnapshot({ reservations: [makeRow({ offsetMin: -5 })] }));
    open("Ionescu");
    expect(detail().getByText(/No-show can be recorded from/)).toBeTruthy();
    fireEvent.click(detail().getByRole("button", { name: "No-show" }));
    expect(detail().getByRole("alert").textContent).toContain(
      "A no-show can be recorded 15 minutes after the start time.",
    );
    expect(m.markNoShow).not.toHaveBeenCalled();
  });

  it("is sent to the server from start + 15 minutes", async () => {
    m.markNoShow.mockResolvedValue(written({ status: "no_show" }));
    setup(makeSnapshot({ reservations: [makeRow({ offsetMin: -20 })] }));
    open("Ionescu");
    fireEvent.click(detail().getByRole("button", { name: "No-show" }));
    await waitFor(() => expect(m.markNoShow).toHaveBeenCalledWith("bistro", { id: "r1" }));
  });

  it("shows the server's too_early when the clocks disagree", async () => {
    m.markNoShow.mockResolvedValue({
      ok: false,
      error: {
        code: "too_early",
        message: "A no-show can be recorded 15 minutes after the start time.",
      },
    });
    setup(makeSnapshot({ reservations: [makeRow({ offsetMin: -16 })] }));
    open("Ionescu");
    fireEvent.click(detail().getByRole("button", { name: "No-show" }));
    expect((await detail().findByRole("alert")).textContent).toContain("15 minutes");
  });
});

describe("pending and errors", () => {
  it("disables every action while a write is pending and does not submit twice", async () => {
    let finish: (v: unknown) => void = () => {};
    m.markArrived.mockReturnValue(new Promise((r) => (finish = r)));
    setup(makeSnapshot({ role: "host", reservations: [makeRow()] }));
    open("Ionescu");
    const arrived = detail().getByRole("button", { name: "Arrived" });
    fireEvent.click(arrived);
    await waitFor(() => expect((arrived as HTMLButtonElement).disabled).toBe(true));
    for (const name of ["Change table", "Change time", "No-show", "Cancel"]) {
      expect((detail().getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    fireEvent.click(arrived);
    expect(m.markArrived).toHaveBeenCalledTimes(1);
    await act(async () => finish(written({ status: "seated" })));
    await waitFor(() => expect((arrived as HTMLButtonElement).disabled).toBe(false));
  });

  it("a rejected action (403, lapsed session) becomes a message, not a crash", async () => {
    m.markArrived.mockRejectedValue(new Error("NEXT_HTTP_ERROR_FALLBACK;403"));
    setup(makeSnapshot({ reservations: [makeRow()] }));
    open("Ionescu");
    fireEvent.click(detail().getByRole("button", { name: "Arrived" }));
    expect((await detail().findByRole("alert")).textContent).toContain("Reload the page");
  });

  it("a failed reload shows a retry instead of throwing", async () => {
    setup(makeSnapshot());
    m.getStaffDayAction.mockRejectedValue(new Error("boom"));
    await act(async () => m.channel.current!.onChange());
    expect((await screen.findByRole("alert")).textContent).toContain("Could not load reservations");
    m.getStaffDayAction.mockResolvedValue(makeSnapshot());
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("maps an action error code to its message in the dialog", async () => {
    m.assignReservationTable.mockResolvedValue({
      ok: false,
      error: {
        code: "table_unavailable",
        message: "That table cannot take this booking at that time.",
      },
    });
    setup(makeSnapshot({ reservations: [makeRow()] }));
    open("Ionescu");
    fireEvent.click(detail().getByRole("button", { name: "Change table" }));
    const dialog = within(screen.getByRole("dialog"));
    await dialog.findByRole("radio", { name: /T2/ });
    fireEvent.click(dialog.getByRole("button", { name: "Use this table" }));
    expect((await dialog.findByRole("alert")).textContent).toContain("cannot take this booking");
    expect(screen.getByRole("dialog")).toBeTruthy(); // stays open
  });
});

describe("message not sent", () => {
  it("tells staff to call the guest after a decline", async () => {
    m.declineReservation.mockResolvedValue(
      written({ status: "declined", messageNotSent: { phone: "+40721000111" } }),
    );
    setup(makeSnapshot({ toConfirm: [makeRow({ status: "requested", table_id: null })] }));
    fireEvent.click(
      within(screen.getByTestId("request-card")).getByRole("button", { name: "Decline" }),
    );
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText(/Reason/), { target: { value: "Fully booked" } });
    fireEvent.click(dialog.getByRole("button", { name: "Decline booking" }));
    const notice = await screen.findByTestId("notice");
    expect(notice.textContent).toContain("Message not sent. Call the guest: +40721000111");
    expect(within(notice).getByRole("link").getAttribute("href")).toBe("tel:+40721000111");
  });
});

describe("decline and cancel need a reason", () => {
  it.each([
    ["Decline", "Decline booking", "declineReservation"],
    ["Cancel", "Cancel booking", "cancelReservation"],
  ] as const)("%s", async (button, submit, action) => {
    m[action].mockResolvedValue(written({ status: "cancelled" }));
    setup(makeSnapshot({ toConfirm: [makeRow({ status: "requested", table_id: null })] }));
    open("Ionescu");
    fireEvent.click(detail().getByRole("button", { name: button }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: submit }));
    expect(dialog.getByText("Enter a reason.")).toBeTruthy();
    expect(m[action]).not.toHaveBeenCalled();
    fireEvent.change(dialog.getByLabelText(/Reason/), { target: { value: "  Closed  " } });
    fireEvent.click(dialog.getByRole("button", { name: submit }));
    await waitFor(() =>
      expect(m[action]).toHaveBeenCalledWith("bistro", { id: "r1", reason: "Closed" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("erase guest details (spec 007 AC 6)", () => {
  const ended = (over = {}) =>
    makeRow({ status: "booked", offsetMin: -300, table_id: null, ...over }); // started 5 h ago, ended 3 h ago

  it("is offered to an owner and a manager for an ended booking", () => {
    for (const role of ["owner", "manager"] as const) {
      const { unmount } = setup(makeSnapshot({ role, reservations: [ended()] }));
      open("Ionescu");
      expect(detail().getByRole("button", { name: "Erase guest details" })).toBeTruthy();
      unmount();
    }
  });

  it.each(["waiter", "host", "kitchen"] as const)("is not offered to a %s", (role) => {
    setup(makeSnapshot({ role, reservations: [ended()] }));
    open("Ionescu");
    expect(detail().queryByRole("button", { name: "Erase guest details" })).toBeNull();
  });

  it.each(["cancelled", "declined", "no_show"] as const)(
    "is offered for a %s booking, even a future one",
    (status) => {
      setup(
        makeSnapshot({
          role: "manager",
          reservations: [makeRow({ status, offsetMin: 60 * 24 * 30 })],
        }),
      );
      open("Ionescu");
      expect(detail().getByRole("button", { name: "Erase guest details" })).toBeTruthy();
    },
  );

  it("is not offered for a booking that has not ended, or one that is already erased", () => {
    setup(makeSnapshot({ role: "owner", reservations: [makeRow({ id: "a", name: "Future" })] }));
    open("Future");
    expect(detail().queryByRole("button", { name: "Erase guest details" })).toBeNull();
  });

  it("an erased booking shows 'Erased' and no button", () => {
    setup(
      makeSnapshot({
        role: "owner",
        reservations: [
          ended({ name: "A. P.", phone: null, note: null, erased_at: "2026-12-27T00:00:00Z" }),
        ],
      }),
    );
    open("A. P.");
    expect(detail().getByText("This guest's details were erased.")).toBeTruthy();
    expect(detail().queryByRole("button", { name: "Erase guest details" })).toBeNull();
    expect(detail().queryByRole("link")).toBeNull();
  });

  it("asks first, then erases that booking and reloads", async () => {
    m.eraseReservationGuest.mockResolvedValue(written({ status: "booked" }));
    setup(makeSnapshot({ role: "manager", reservations: [ended()] }));
    open("Ionescu");
    fireEvent.click(detail().getByRole("button", { name: "Erase guest details" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(
      dialog.getByText("Erase this guest's name, phone and email now? This can't be undone."),
    ).toBeTruthy();
    expect(m.eraseReservationGuest).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button", { name: "Erase guest details" }));
    await waitFor(() =>
      expect(m.eraseReservationGuest).toHaveBeenCalledWith("bistro", { id: "r1" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(m.getStaffDayAction).toHaveBeenCalled();
  });

  it("keeps the dialog open with the server's message when the erase is refused", async () => {
    m.eraseReservationGuest.mockResolvedValue({
      ok: false,
      error: { code: "booking_not_ended", message: "Cancel the booking first." },
    });
    setup(makeSnapshot({ role: "manager", reservations: [ended()] }));
    open("Ionescu");
    fireEvent.click(detail().getByRole("button", { name: "Erase guest details" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Erase guest details" }),
    );
    expect(await screen.findByText("Cancel the booking first.")).toBeTruthy();
  });

  it("'Back' closes the dialog without calling the server", () => {
    setup(makeSnapshot({ role: "owner", reservations: [ended()] }));
    open("Ionescu");
    fireEvent.click(detail().getByRole("button", { name: "Erase guest details" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Back" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(m.eraseReservationGuest).not.toHaveBeenCalled();
  });
});

describe("messages of an erased booking", () => {
  it("says 'Address erased' instead of the call link", () => {
    setup(
      makeSnapshot({
        messages: [
          makeMessage({
            id: "1",
            status: "failed",
            redacted_at: "2026-12-27T00:00:00Z",
            reservation: { name: "A. P.", starts_at: new Date().toISOString(), phone: null },
          }),
        ],
      }),
    );
    const row = within(screen.getByTestId("message-row"));
    expect(row.getByText("Address erased")).toBeTruthy();
    expect(row.queryByRole("link")).toBeNull();
  });
});

describe("confirm", () => {
  it("offers free tables, smallest preselected, and confirms with the chosen one", async () => {
    m.confirmReservation.mockResolvedValue(written());
    setup(makeSnapshot({ toConfirm: [makeRow({ status: "requested", table_id: null })] }));
    fireEvent.click(
      within(screen.getByTestId("request-card")).getByRole("button", { name: "Confirm" }),
    );
    const dialog = within(screen.getByRole("dialog"));
    const first = (await dialog.findByRole("radio", { name: /T1/ })) as HTMLInputElement;
    expect(first.checked).toBe(true);
    expect(m.getFreeTablesAction).toHaveBeenCalledWith(
      "bistro",
      expect.objectContaining({ party: 4, exclude_id: "r1" }),
    );
    fireEvent.click(dialog.getByRole("radio", { name: /T2/ }));
    fireEvent.click(dialog.getByRole("button", { name: "Confirm booking" }));
    await waitFor(() =>
      expect(m.confirmReservation).toHaveBeenCalledWith("bistro", { id: "r1", table_id: "t2" }),
    );
  });

  it("says so when no table is free", async () => {
    m.getFreeTablesAction.mockResolvedValue({ ok: true, data: [] });
    setup(makeSnapshot({ toConfirm: [makeRow({ status: "requested", table_id: null })] }));
    fireEvent.click(
      within(screen.getByTestId("request-card")).getByRole("button", { name: "Confirm" }),
    );
    expect((await screen.findByText(/No table is free/)).textContent).toBeTruthy();
  });
});

describe("live updates and the day picker", () => {
  it("reloads the day when the channel reports a change and when it subscribes", async () => {
    setup(makeSnapshot());
    await act(async () => m.channel.current!.onChange());
    await waitFor(() => expect(m.getStaffDayAction).toHaveBeenCalledTimes(1));
    await act(async () => m.channel.current!.onSubscribed());
    await waitFor(() => expect(m.getStaffDayAction).toHaveBeenCalledTimes(2));
  });

  it("reloads the day when /manage/tables saves (spec 006 AC 18)", async () => {
    setup(makeSnapshot());
    await act(async () => m.tablesChannel.current!());
    await waitFor(() => expect(m.getStaffDayAction).toHaveBeenCalledTimes(1));
  });

  it("shows a booking that arrives over the channel", async () => {
    const snap = makeSnapshot();
    setup(snap);
    expect(screen.queryByText("Marin")).toBeNull();
    m.getStaffDayAction.mockResolvedValue({
      ...snap,
      reservations: [makeRow({ id: "n", name: "Marin" })],
    });
    await act(async () => m.channel.current!.onChange());
    expect(await screen.findByRole("button", { name: /Open booking of Marin/ })).toBeTruthy();
  });

  it("steps through the horizon: no earlier than today, no later than the horizon", async () => {
    const snap = makeSnapshot();
    setup(snap);
    expect(
      (screen.getByRole("button", { name: "Previous day" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    m.getStaffDayAction.mockResolvedValue({ ...snap, day: addDays(snap.day, 1) });
    fireEvent.click(screen.getByRole("button", { name: "Next day" }));
    await waitFor(() =>
      expect(m.getStaffDayAction).toHaveBeenCalledWith("bistro", addDays(snap.day, 1)),
    );
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Previous day" }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
  });

  it("disables 'Next day' on the last day of the horizon", () => {
    const base = makeSnapshot();
    setup(makeSnapshot({ day: addDays(base.day, 14) }));
    expect((screen.getByRole("button", { name: "Next day" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("keeps the picked day when a channel reload fires while the day is loading", async () => {
    const snap = makeSnapshot();
    setup(snap);
    const next = addDays(snap.day, 1);
    let finish: (v: StaffDaySnapshot) => void = () => {};
    m.getStaffDayAction.mockImplementation(
      (_slug: string, day: string) =>
        new Promise<StaffDaySnapshot>((r) => {
          if (day === next) finish = r;
          else r(snap);
        }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Next day" }));
    await act(async () => m.channel.current!.onChange()); // a write by someone else, meanwhile
    await waitFor(() => expect(m.getStaffDayAction).toHaveBeenLastCalledWith("bistro", next));
    await act(async () => finish({ ...snap, day: next }));
    await waitFor(() =>
      expect(screen.getByTestId("day-label").textContent).toBe(formatDayLabel(next)),
    );
  });

  it("two quick taps on 'Next day' step two days", async () => {
    const snap = makeSnapshot();
    setup(snap);
    m.getStaffDayAction.mockImplementation(async (_s: string, day: string) => ({ ...snap, day }));
    fireEvent.click(screen.getByRole("button", { name: "Next day" }));
    fireEvent.click(screen.getByRole("button", { name: "Next day" }));
    await waitFor(() =>
      expect(m.getStaffDayAction).toHaveBeenLastCalledWith("bistro", addDays(snap.day, 2)),
    );
  });
});

describe("new booking on another day", () => {
  it("jumps to the booking's day and says so", async () => {
    const snap = makeSnapshot();
    const day = addDays(snap.day, 3);
    const startsAt = `${day}T17:00:00+00:00`;
    m.getStaffAvailabilityAction.mockResolvedValue({
      ok: true,
      data: [{ starts_at: startsAt, local_time: "19:00", available: true, reason: null }],
    });
    m.createStaffBooking.mockResolvedValue(written({ id: "n1", starts_at: startsAt }));
    setup(snap);
    m.getStaffDayAction.mockResolvedValue({
      ...snap,
      day,
      reservations: [makeRow({ id: "n1", name: "Marin" })],
    });
    fireEvent.click(screen.getByRole("button", { name: "New booking" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Day"), { target: { value: day } });
    fireEvent.click(await dialog.findByRole("radio", { name: /19:00/ }));
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Marin" } });
    fireEvent.change(dialog.getByRole("textbox", { name: "Phone" }), {
      target: { value: "0721000111" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Create booking" }));
    await waitFor(() => expect(m.getStaffDayAction).toHaveBeenLastCalledWith("bistro", day));
    expect((await screen.findByTestId("notice")).textContent).toContain("Booking created for");
    expect(screen.getByRole("button", { name: /Open booking of Marin/ })).toBeTruthy();
  });
});

describe("table dialog before the tables load", () => {
  it("does not send a blank choice", async () => {
    m.getFreeTablesAction.mockReturnValue(new Promise(() => {}));
    setup(makeSnapshot({ reservations: [makeRow()] }));
    open("Ionescu");
    fireEvent.click(detail().getByRole("button", { name: "Change table" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Use this table" }));
    expect(dialog.getByText(/pick one/)).toBeTruthy();
    expect(m.assignReservationTable).not.toHaveBeenCalled();
  });
});
