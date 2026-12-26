// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { StaffMemberRow } from "@repo/shared";
import { makeActivityRow, RON } from "@/lib/domain/activity/fixtures";
import type { Ticket, TicketLine } from "@/lib/domain/tickets";
import type { PosMapArea, PosMapTable } from "@/lib/pos/types";
import type { StatsDayBlock } from "@/lib/manage/stats";

vi.mock("@/app/r/[tenant]/pos/actions", () => ({ getPosSnapshotAction: vi.fn() }));
vi.mock("@/app/r/[tenant]/pos/requests/actions", () => ({ getRequestsSummaryAction: vi.fn() }));
vi.mock("@/app/r/[tenant]/pos/reservations/actions", () => ({ getReservedBadgesAction: vi.fn() }));
vi.mock("@/lib/realtime/use-tenant-channel", () => ({ useTenantChannel: () => "live" }));
vi.mock("@/lib/realtime/use-tables-channel", () => ({ useTablesChannel: () => "live" }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { ActivityList } from "@/components/manage/activity/ActivityList";
import { DayBlockView } from "@/components/manage/stats/StatsBlocks";
import { StaffMemberItem } from "@/components/manage/staff/StaffMemberItem";
import { TableMap } from "@/components/pos/TableMap";
import { TicketCard } from "@/components/pos/station/TicketCard";
import { Card } from "./Card";
import { CardSkeleton } from "./CardSkeleton";
import { DataTable, type DataTableColumn } from "./DataTable";
import { DataTableSkeleton } from "./DataTableSkeleton";
import { KdsTicketSkeleton } from "./KdsTicketSkeleton";
import { ListRowsSkeleton } from "./ListRowsSkeleton";
import { StatBlockSkeleton } from "./StatBlockSkeleton";
import { TableMapSkeleton } from "./TableMapSkeleton";

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

const first = (c: HTMLElement) => c.firstElementChild as HTMLElement;
const classes = (els: Iterable<Element>) => [...els].map((e) => e.className);

describe("CardSkeleton", () => {
  it.each(["panel", "ticket", "inset"] as const)("has the box of a %s Card", (variant) => {
    const real = render(<Card variant={variant}>x</Card>);
    const skeleton = render(<CardSkeleton variant={variant} />);
    expect(first(skeleton.container).tagName).toBe(first(real.container).tagName);
    expect(first(skeleton.container).className).toBe(first(real.container).className);
    expect(first(skeleton.container).getAttribute("aria-hidden")).toBe("true");
  });

  it("draws one line per `lines` plus the heading", () => {
    const { container } = render(<CardSkeleton lines={4} />);
    expect(container.querySelectorAll("[data-testid=skeleton-line]")).toHaveLength(5);
  });
});

type Row = { id: string };
const columns: DataTableColumn<Row>[] = [
  { key: "name", header: "Name", cell: (r) => r.id },
  { key: "seats", header: "Seats", align: "end", width: "6rem", cell: (r) => r.id },
  { key: "id", header: "Id", hideBelow: "md", cell: (r) => r.id },
  { key: "act", header: "Actions", headerHidden: true, cell: (r) => r.id },
];

describe("DataTableSkeleton", () => {
  it.each([{ dense: false }, { dense: true }])(
    "has the rows, columns and cell classes of the DataTable ($dense)",
    ({ dense }) => {
      const rows = [{ id: "1" }, { id: "2" }, { id: "3" }];
      const real = render(
        <DataTable
          columns={columns}
          rows={rows}
          getRowKey={(r) => r.id}
          caption="T"
          dense={dense}
        />,
      ).container;
      const sk = render(<DataTableSkeleton columns={columns} rows={3} dense={dense} />).container;
      expect(sk.querySelectorAll("thead th")).toHaveLength(columns.length);
      expect(sk.querySelectorAll("tbody tr")).toHaveLength(3);
      expect(classes(sk.querySelectorAll("thead th"))).toEqual(
        classes(real.querySelectorAll("thead th")),
      );
      expect(classes(sk.querySelectorAll("tbody tr:first-child > *"))).toEqual(
        classes(real.querySelectorAll("tbody tr:first-child > *")),
      );
      expect(sk.querySelector("table")!.className).toBe(real.querySelector("table")!.className);
      expect(first(sk).getAttribute("aria-hidden")).toBe("true");
    },
  );

  it("can leave the header out for rows below a list", () => {
    const { container } = render(
      <DataTableSkeleton columns={columns} rows={3} showHeader={false} />,
    );
    expect(container.querySelector("thead")).toBeNull();
    expect(container.querySelectorAll("tbody tr")).toHaveLength(3);
  });
});

describe("ListRowsSkeleton", () => {
  it("divided: same list, rows and four columns as the activity log", () => {
    const rows = [1, 2, 3].map((n) => makeActivityRow({ id: String(n) }));
    const real = render(
      <ActivityList rows={rows} timezone="Europe/Bucharest" format={RON} orderBase={null} />,
    ).container;
    const sk = render(<ListRowsSkeleton rows={3} />).container;
    const realList = real.querySelector("ol")!;
    const skList = sk.querySelector("ol")!;
    expect(skList.className).toBe(realList.className);
    expect(skList.children).toHaveLength(realList.children.length);
    expect(skList.children[0]!.className).toBe(realList.children[0]!.className);
    expect(skList.children[0]!.children).toHaveLength(realList.children[0]!.children.length);
  });

  it("cards: same row box as a staff member", () => {
    const member: StaffMemberRow = {
      member_id: "m1",
      user_id: "u1",
      display_name: "Ana",
      email: "a@x.test",
      role: "waiter",
      active: true,
      last_seen_at: null,
      joined_at: "2026-12-01T00:00:00Z",
      is_self: false,
    };
    const real = render(
      <ul>
        <StaffMemberItem
          member={member}
          viewer="owner"
          invitable={[]}
          readOnly
          busy={false}
          nowIso="2026-12-25T10:00:00Z"
          onAction={() => {}}
        />
      </ul>,
    ).container;
    const sk = render(<ListRowsSkeleton rows={2} variant="cards" />).container;
    expect(sk.querySelector("ul")!.className).toBe("space-y-3");
    expect(sk.querySelectorAll("li")).toHaveLength(2);
    expect(sk.querySelector("li")!.className).toBe(real.querySelector("li")!.className);
  });
});

describe("StatBlockSkeleton", () => {
  it("has the figure cards, grids and panels of a stats block", () => {
    const block: StatsDayBlock = {
      currency: "RON",
      revenue_minor: 100,
      tips_minor: 0,
      bills: 1,
      covers: 2,
      avg_bill_minor: 100,
      avg_per_cover_minor: 50,
      hours: [],
      top_items: [],
    };
    const real = render(<DayBlockView block={block} format={RON} />).container;
    const sk = render(<StatBlockSkeleton />).container;
    const grids = (c: HTMLElement) => classes(c.querySelectorAll(":scope > div > div")).slice(0, 2);
    // outer wrapper, figures grid, panels grid
    expect(first(sk).className).toBe(first(real).className);
    expect(grids(sk)).toEqual(grids(real));
    const cards = (c: HTMLElement, sel: string) => classes(c.querySelectorAll(sel));
    expect(cards(sk, ".rounded-ticket")).toEqual(cards(real, ".rounded-ticket"));
    expect(cards(sk, ".rounded-card")).toHaveLength(2);
    expect(cards(sk, ".rounded-card")).toEqual(cards(real, ".rounded-card"));
  });
});

const tbl = (n: number): PosMapTable => ({
  id: `t${n}`,
  label: `S${n}`,
  seats: 4,
  shape: "square",
  width: 2,
  height: 2,
  pos_x: n * 3,
  pos_y: 0,
  order: null,
});
const area = (id: string, tables: number): PosMapArea => ({
  id,
  name: `Area ${id}`,
  grid_width: 30,
  grid_height: 8,
  tables: Array.from({ length: tables }, (_, i) => tbl(i)),
  elements: [],
});

describe("TableMapSkeleton", () => {
  it("has the area tabs, tiles and layout grid of the table map", () => {
    const real = render(
      <TableMap
        slug="bistro"
        tablesHref="/r/bistro/pos/tables"
        initial={{
          tenantId: "x",
          serverTime: new Date().toISOString(),
          areas: [area("a", 6), area("b", 2)],
        }}
      />,
    ).container;
    const sk = render(<TableMapSkeleton areas={2} tiles={6} />).container;
    expect(first(sk).className).toBe(first(real).className);
    expect(sk.querySelectorAll("[role=group] > *, .flex-wrap > .flex-wrap > *")).toHaveLength(
      real.querySelectorAll("[role=group] button").length,
    );
    expect(sk.querySelectorAll("[data-testid=skeleton-map-viewport] > *")).toHaveLength(
      real.querySelectorAll("[data-testid=map-table]").length,
    );
    const grid = (c: HTMLElement) => c.querySelector(".grid.gap-4")!.className;
    expect(grid(sk)).toBe(grid(real));
    expect(sk.querySelector("aside")!.className).toMatch(/\bhidden\b.*\blg:block\b/);
  });

  it("shows no status: neutral tiles only", () => {
    const { container } = render(<TableMapSkeleton />);
    expect(container.innerHTML).not.toMatch(
      /table-(free|seated|reserved|bill|attention)|data-state/,
    );
    expect(container.textContent).toBe("");
  });
});

describe("KdsTicketSkeleton", () => {
  const mkLine = (n: number): TicketLine => ({
    id: `l${n}`,
    order_id: "o",
    send_batch: 1,
    station: "kitchen",
    name: `Dish ${n}`,
    quantity: 1,
    note: null,
    status: "sent",
    sent_at: "2026-12-25T10:00:00Z",
    ready_at: null,
    bumped_at: null,
    void_reason: null,
  });
  const ticket: Ticket = {
    number: 1,
    tableLabel: "T1",
    openerName: "Ana",
    key: "o:1:kitchen",
    order_id: "o",
    send_batch: 1,
    station: "kitchen",
    sentAt: "2026-12-25T10:00:00Z",
    bumpedAt: null,
    lines: [mkLine(1), mkLine(2), mkLine(3)],
  };

  it("has the card, header and item rows of a ticket", () => {
    const real = render(
      <TicketCard
        ticket={ticket}
        now={Date.parse("2026-12-25T10:05:00Z")}
        role="waiter"
        readOnly
        busy={false}
        handlers={{
          onStart: () => {},
          onReady: () => {},
          onHandOver: () => {},
          onLineStart: () => {},
          onLineReady: () => {},
        }}
      />,
    ).container;
    const sk = render(<KdsTicketSkeleton lines={3} />).container;
    const r = first(real);
    const s = first(sk);
    expect(s.tagName).toBe(r.tagName);
    // Same classes; a real ticket only adds its border colour (line, or danger when late).
    const sorted = (el: Element) => el.className.split(" ").sort();
    expect(sorted(s)).toEqual(sorted(r));
    expect(s.querySelector("header")!.className).toBe(r.querySelector("header")!.className);
    expect(s.querySelector("ul")!.className).toBe(r.querySelector("ul")!.className);
    expect(s.querySelectorAll("li")).toHaveLength(r.querySelectorAll("li").length);
    expect(s.querySelector("li")!.className).toBe(r.querySelector("li")!.className);
  });
});
