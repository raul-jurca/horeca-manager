// @vitest-environment jsdom
import type { LineStatus, TenantRole } from "@repo/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  setTicketStatus: vi.fn(),
  bumpTicket: vi.fn(),
  unbumpTicket: vi.fn(),
  setLineStatus: vi.fn(),
  getStationSnapshotAction: vi.fn(),
  channel: { onChange: () => {}, onSubscribed: () => {} },
}));

vi.mock("@/app/r/[tenant]/pos/station-actions", () => ({
  setTicketStatus: m.setTicketStatus,
  bumpTicket: m.bumpTicket,
  unbumpTicket: m.unbumpTicket,
  getStationSnapshotAction: m.getStationSnapshotAction,
}));
vi.mock("@/app/r/[tenant]/pos/actions", () => ({ setLineStatus: m.setLineStatus }));
vi.mock("@/lib/realtime/use-tenant-channel", () => ({
  useTenantChannel: (o: { onChange: () => void; onSubscribed: () => void }) => {
    m.channel = o;
    return "live";
  },
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import type { StationSnapshot } from "@/lib/pos/get-station-snapshot";
import type { Ticket, TicketLine } from "@/lib/domain/tickets";
import { StationDisplay } from "./StationDisplay";

const NOW = Date.parse("2026-12-24T12:00:00.000Z");
const iso = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let lineSeq = 0;
function line(status: LineStatus, over: Partial<TicketLine> = {}): TicketLine {
  lineSeq += 1;
  return {
    id: ID(lineSeq),
    order_id: ID(900),
    send_batch: 1,
    station: "kitchen",
    name: `Dish ${lineSeq}`,
    quantity: 1,
    note: null,
    status,
    sent_at: iso(3),
    ready_at: null,
    bumped_at: null,
    void_reason: null,
    ...over,
  };
}

function ticket(over: Partial<Ticket> & { lines: TicketLine[] }): Ticket {
  const orderId = over.order_id ?? ID(900);
  const batch = over.send_batch ?? 1;
  return {
    number: 58,
    tableLabel: "T7",
    openerName: "Andrei P.",
    key: `${orderId}:${batch}:kitchen`,
    order_id: orderId,
    send_batch: batch,
    station: "kitchen",
    sentAt: iso(3),
    bumpedAt: null,
    ...over,
  };
}

function snapshot(tickets: Ticket[]): StationSnapshot {
  return {
    tenantId: ID(1),
    station: "kitchen",
    serverTime: new Date(NOW).toISOString(),
    timeZone: "UTC",
    tickets,
  };
}

function setup(tickets: Ticket[], role: TenantRole = "waiter") {
  m.getStationSnapshotAction.mockResolvedValue({ ok: true, data: snapshot(tickets) });
  return render(
    <StationDisplay
      slug="bistro"
      station="kitchen"
      initial={snapshot(tickets)}
      role={role}
      readOnly={role === "host"}
      mapHref="/r/bistro/pos"
    />,
  );
}

const inColumn = (c: string) => within(screen.getByTestId(`column-${c}`));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  lineSeq = 0;
  m.setTicketStatus.mockResolvedValue({ ok: true, data: [] });
  m.bumpTicket.mockResolvedValue({ ok: true, data: [] });
  m.unbumpTicket.mockResolvedValue({ ok: true, data: [] });
  m.setLineStatus.mockResolvedValue({ ok: true, data: {} });
  m.getStationSnapshotAction.mockResolvedValue({ ok: true, data: snapshot([]) });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("StationDisplay", () => {
  it("puts tickets in New, Preparing and Ready by their least advanced line", () => {
    setup([
      ticket({ order_id: ID(1), key: "n", tableLabel: "A1", lines: [line("sent")] }),
      ticket({
        order_id: ID(2),
        key: "p",
        tableLabel: "B2",
        lines: [line("preparing"), line("ready")],
      }),
      ticket({
        order_id: ID(3),
        key: "r",
        tableLabel: "C3",
        lines: [line("ready"), line("served")],
      }),
    ]);
    expect(inColumn("new").getByText("A1")).toBeTruthy();
    expect(inColumn("preparing").getByText("B2")).toBeTruthy();
    expect(inColumn("ready").getByText("C3")).toBeTruthy();
    expect(inColumn("new").queryByText("B2")).toBeNull();
  });

  it("shows an empty message for a column without tickets", () => {
    setup([]);
    expect(inColumn("new").getByText("No new tickets")).toBeTruthy();
    expect(inColumn("ready").getByText("Nothing ready")).toBeTruthy();
  });

  it("shows order number, table, opener, minutes, quantity, name and note", () => {
    setup([
      ticket({
        sentAt: iso(4),
        lines: [line("sent", { name: "Carbonara", quantity: 2, note: "no bacon" })],
      }),
    ]);
    expect(screen.getByText("T7")).toBeTruthy();
    expect(screen.getByText("#58 · Andrei P.")).toBeTruthy();
    expect(screen.getByText("4 min")).toBeTruthy();
    expect(screen.getByText("Carbonara")).toBeTruthy();
    expect(screen.getByText("no bacon")).toBeTruthy();
    expect(screen.getByText("2")).toBeTruthy();
  });

  it("labels a ticket Late in text after 15 minutes, and not before", () => {
    setup([
      ticket({
        order_id: ID(1),
        key: "late",
        tableLabel: "L1",
        sentAt: iso(16),
        lines: [line("sent")],
      }),
      ticket({
        order_id: ID(2),
        key: "ok",
        tableLabel: "O2",
        sentAt: iso(15),
        lines: [line("sent")],
      }),
    ]);
    const tickets = screen.getAllByTestId("ticket");
    const late = tickets.find((t) => t.getAttribute("data-late") === "true")!;
    expect(within(late).getByText("Late")).toBeTruthy();
    expect(within(late).getByText("L1")).toBeTruthy();
    expect(screen.getAllByText("Late")).toHaveLength(1);
  });

  it("does not label a ready ticket Late", () => {
    setup([ticket({ sentAt: iso(40), lines: [line("ready")] })]);
    expect(screen.queryByText("Late")).toBeNull();
  });

  it("strikes a voided line through and says Voided in text", () => {
    setup([ticket({ lines: [line("sent", { name: "Soup" }), line("voided", { name: "Steak" })] })]);
    const steak = screen.getByText("Steak");
    expect(steak.className).toContain("line-through");
    const row = steak.closest("[data-testid=ticket-line]") as HTMLElement;
    expect(within(row).getByText("Voided")).toBeTruthy();
    expect(screen.getByText("Soup").className).not.toContain("line-through");
  });

  it("shows a ticket with only voided lines in Ready, and lets it be handed over", async () => {
    setup([ticket({ lines: [line("voided", { name: "Steak" })] })]);
    expect(inColumn("ready").getByText("All items voided")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Hand over ticket/ }));
    });
    expect(m.bumpTicket).toHaveBeenCalledWith("bistro", {
      order_id: ID(900),
      send_batch: 1,
      station: "kitchen",
    });
  });

  it("renders the summary line", () => {
    setup([
      ticket({ order_id: ID(1), key: "a", sentAt: iso(14), lines: [line("sent")] }),
      ticket({ order_id: ID(2), key: "b", sentAt: iso(2), lines: [line("preparing")] }),
      ticket({ order_id: ID(3), key: "c", sentAt: iso(30), lines: [line("ready")] }),
    ]);
    expect(screen.getByTestId("station-summary").textContent).toBe(
      "3 tickets · oldest waiting 14 min",
    );
  });

  it("says nothing is waiting when only ready tickets remain", () => {
    setup([ticket({ lines: [line("ready")] })]);
    expect(screen.getByTestId("station-summary").textContent).toBe("1 ticket · nothing waiting");
  });

  it("Start, Ready and Handed over call the right actions, then reload", async () => {
    setup([
      ticket({ order_id: ID(1), key: "n", tableLabel: "A1", lines: [line("sent")] }),
      ticket({ order_id: ID(2), key: "p", tableLabel: "B2", lines: [line("preparing")] }),
      ticket({ order_id: ID(3), key: "r", tableLabel: "C3", lines: [line("ready")] }),
    ]);
    const key = (n: number) => ({ order_id: ID(n), send_batch: 1, station: "kitchen" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start ticket, table A1" }));
    });
    expect(m.setTicketStatus).toHaveBeenLastCalledWith("bistro", {
      ...key(1),
      status: "preparing",
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Mark ticket ready, table B2" }));
    });
    expect(m.setTicketStatus).toHaveBeenLastCalledWith("bistro", { ...key(2), status: "ready" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Hand over ticket, table C3" }));
    });
    expect(m.bumpTicket).toHaveBeenCalledWith("bistro", key(3));
    expect(m.getStationSnapshotAction).toHaveBeenCalledTimes(3);
  });

  it("while a Start is in flight the ticket's buttons are disabled and Start shows its pending label", async () => {
    let finish: (v: { ok: true; data: null }) => void = () => {};
    m.setTicketStatus.mockReturnValueOnce(new Promise((r) => (finish = r)));
    setup([
      ticket({ order_id: ID(1), key: "n", tableLabel: "A1", lines: [line("sent")] }),
      ticket({ order_id: ID(2), key: "p", tableLabel: "B2", lines: [line("preparing")] }),
    ]);
    const start = screen.getByRole("button", { name: "Start ticket, table A1" });
    await act(async () => {
      fireEvent.click(start);
    });
    expect(start.getAttribute("aria-busy")).toBe("true");
    expect((start as HTMLButtonElement).disabled).toBe(true);
    expect(start.textContent).toContain("Saving…");
    // another ticket is untouched
    const other = screen.getByRole("button", { name: "Mark ticket ready, table B2" });
    expect((other as HTMLButtonElement).disabled).toBe(false);
    await act(async () => finish({ ok: true, data: null }));
    expect((start as HTMLButtonElement).disabled).toBe(false);
  });

  it("offers Start and Ready on a new ticket, Ready on a preparing one, Handed over on a ready one", () => {
    setup([
      ticket({ order_id: ID(1), key: "n", tableLabel: "A1", lines: [line("sent")] }),
      ticket({ order_id: ID(2), key: "p", tableLabel: "B2", lines: [line("preparing")] }),
      ticket({ order_id: ID(3), key: "r", tableLabel: "C3", lines: [line("ready")] }),
    ]);
    const names = (c: string) =>
      inColumn(c)
        .getAllByRole("button")
        // a PendingButton also holds its (hidden) pending label
        .map((b) => b.textContent?.replace("Saving…", ""));
    expect(names("new")).toEqual(["Start", "Ready"]);
    expect(names("preparing")).toEqual(["Ready"]);
    expect(names("ready")).toEqual(["Handed over"]);
  });

  it("moves a single line with the line buttons when a ticket has several lines", async () => {
    const lines = [line("sent", { name: "Soup" }), line("sent", { name: "Steak" })];
    setup([ticket({ lines })]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start Soup" }));
    });
    expect(m.setLineStatus).toHaveBeenCalledWith("bistro", {
      line_id: lines[0]!.id,
      status: "preparing",
    });
  });

  it("gives a host no write control, only the read-only tickets", () => {
    setup(
      [
        ticket({ order_id: ID(1), key: "n", lines: [line("sent"), line("sent")] }),
        ticket({ order_id: ID(2), key: "r", lines: [line("ready")] }),
      ],
      "host",
    );
    expect(screen.getByText("View only")).toBeTruthy();
    const buttons = screen.getAllByRole("button").map((b) => b.textContent);
    expect(buttons).toEqual(["Recall (0)"]);
  });

  it("lists recently handed-over tickets in Recall and puts one back", async () => {
    const bumped = ticket({
      order_id: ID(5),
      key: "b",
      tableLabel: "Z9",
      number: 41,
      bumpedAt: iso(5),
      lines: [line("ready", { order_id: ID(5), bumped_at: iso(5) })],
    });
    setup([bumped, ticket({ order_id: ID(6), key: "a", lines: [line("sent")] })]);
    // A bumped ticket is off the display and only in the recall list.
    expect(screen.getAllByTestId("ticket")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Recall (1)" }));
    const item = screen.getByTestId("recall-ticket");
    expect(within(item).getByText("Z9")).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(item).getByRole("button", { name: "Put back ticket, table Z9" }));
    });
    expect(m.unbumpTicket).toHaveBeenCalledWith("bistro", {
      order_id: ID(5),
      send_batch: 1,
      station: "kitchen",
    });
  });

  it("shows Recall to a host without the put-back button", () => {
    const bumped = ticket({
      bumpedAt: iso(5),
      lines: [line("ready", { bumped_at: iso(5) })],
    });
    setup([bumped], "host");
    fireEvent.click(screen.getByRole("button", { name: "Recall (1)" }));
    expect(screen.getByTestId("recall-ticket")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Put back/ })).toBeNull();
  });

  it("explains an empty Recall list", () => {
    setup([]);
    fireEvent.click(screen.getByRole("button", { name: "Recall (0)" }));
    expect(screen.getByText("No tickets were handed over today")).toBeTruthy();
  });

  it("reloads the snapshot when the channel reports a change", async () => {
    setup([]);
    await act(async () => {
      m.channel.onChange();
    });
    expect(m.getStationSnapshotAction).toHaveBeenCalledWith("bistro", "kitchen");
  });

  it("shows an action error and keeps the page, but ignores a repeated Start", async () => {
    setup([ticket({ lines: [line("sent")] })]);
    m.setTicketStatus.mockResolvedValueOnce({
      ok: false,
      error: { code: "invalid_transition", message: "nope" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Start ticket/ }));
    });
    expect(screen.queryByRole("alert")).toBeNull();
    m.setTicketStatus.mockResolvedValueOnce({
      ok: false,
      error: { code: "forbidden", message: "Not allowed" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Start ticket/ }));
    });
    expect(screen.getByRole("alert").textContent).toContain("Not allowed");
  });

  it("shows a message and keeps the tickets when a reload throws", async () => {
    setup([ticket({ lines: [line("sent")] })]);
    m.getStationSnapshotAction.mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      m.channel.onChange();
    });
    expect(screen.getByRole("alert").textContent).toContain("Could not refresh");
    expect(screen.getAllByTestId("ticket")).toHaveLength(1);
  });

  it("links back to the table map", () => {
    setup([]);
    expect(screen.getByRole("link", { name: "Table map" }).getAttribute("href")).toBe(
      "/r/bistro/pos",
    );
  });
});
