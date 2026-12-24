import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  LINE_STATUSES,
  MAX_GUEST_COUNT,
  MAX_LINE_QUANTITY,
  MAX_NOTE_LENGTH,
  MAX_VOID_REASON_LENGTH,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  POS_ERROR_CODES,
  STATIONS,
  addLineInputSchema,
  bumpTicketInputSchema,
  cancelOrderInputSchema,
  closeOrderInputSchema,
  editLineInputSchema,
  menuCategoryInputSchema,
  openOrderInputSchema,
  orderLineSchema,
  orderSchema,
  paymentSchema,
  recordPaymentInputSchema,
  removeLineInputSchema,
  sendOrderInputSchema,
  setBillRequestedInputSchema,
  setGuestCountInputSchema,
  setLineStatusInputSchema,
  setMenuItemAvailableInputSchema,
  setTicketStatusInputSchema,
  voidLineInputSchema,
  voidPaymentInputSchema,
} from "../index";

const sql = readFileSync(
  new URL("../../../../supabase/migrations/20261224000000_pos.sql", import.meta.url),
  "utf8",
);

/** The values of `<column> ... in ('a', 'b', ...)` or `check (<column> in (...))` in the migration. */
function checkValues(column: string): string[] {
  const m = new RegExp(
    `${column}\\s+(?:text\\s+not null\\s+(?:default\\s+'[a-z]+'\\s+)?)?check\\s*\\(\\s*${column}\\s+in\\s*\\(([^)]*)\\)`,
  ).exec(sql);
  if (!m) throw new Error(`no check found for ${column}`);
  return [...m[1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]!);
}

describe("constants match the SQL checks", () => {
  it("order status", () => {
    const m = /status text not null default 'open' check \(status in \(([^)]*)\)\)/.exec(sql)!;
    expect([...m[1]!.matchAll(/'([a-z]+)'/g)].map((x) => x[1])).toEqual([...ORDER_STATUSES]);
  });
  it("line status", () => {
    const m = /status text not null default 'draft'\s+check \(status in \(([^)]*)\)\)/.exec(sql)!;
    expect([...m[1]!.matchAll(/'([a-z]+)'/g)].map((x) => x[1])).toEqual([...LINE_STATUSES]);
  });
  it("stations (category and line)", () => {
    expect(/station in \('kitchen', 'bar'\)/.test(sql)).toBe(true);
    expect(checkValues("station")).toEqual([...STATIONS]);
  });
  it("payment methods", () => {
    expect(checkValues("method")).toEqual([...PAYMENT_METHODS]);
  });
  it("numeric limits", () => {
    expect(sql).toContain(
      `quantity int not null check (quantity between 1 and ${MAX_LINE_QUANTITY})`,
    );
    expect(sql).toContain(`check (guest_count between 1 and ${MAX_GUEST_COUNT})`);
    expect(sql).toContain(`check (length(note) between 1 and ${MAX_NOTE_LENGTH})`);
    expect(sql).toContain(`check (length(void_reason) between 1 and ${MAX_VOID_REASON_LENGTH})`);
  });
  it("error codes and SQLSTATEs", () => {
    const pairs = [...sql.matchAll(/when '([a-z_]+)' then '([0-9A-Z]{5})'/g)].map(
      (m) => [m[1], m[2]] as const,
    );
    expect(Object.fromEntries(pairs)).toEqual(POS_ERROR_CODES);
  });
});

const id = "10000000-0000-0000-0000-000000000001";
const key = "6f1c5f0e-7c1e-4a0e-9a63-3f0d6c2b8a11";
const ts = "2026-12-24T10:00:00.123456+00:00";

describe("row schemas", () => {
  const order = {
    id,
    tenant_id: id,
    table_id: id,
    number: 58,
    status: "open",
    guest_count: 4,
    bill_requested_at: null,
    opened_by: id,
    opened_at: ts,
    closed_at: null,
    version: 1,
    created_at: ts,
    updated_at: ts,
  };
  it("order", () => {
    expect(orderSchema.safeParse(order).success).toBe(true);
    expect(orderSchema.safeParse({ ...order, status: "paid" }).success).toBe(false);
    expect(orderSchema.safeParse({ ...order, guest_count: 0 }).success).toBe(false);
    expect(orderSchema.safeParse({ ...order, number: 0 }).success).toBe(false);
    expect(orderSchema.safeParse({ ...order, number: undefined }).success).toBe(false);
  });
  const line = {
    id,
    tenant_id: id,
    order_id: id,
    menu_item_id: id,
    name: "Schnitzel",
    unit_price_minor: 4500,
    currency: "RON",
    station: "kitchen",
    quantity: 2,
    note: null,
    status: "draft",
    send_batch: null,
    client_key: key,
    sent_at: null,
    ready_at: null,
    served_at: null,
    bumped_at: null,
    voided_by: null,
    void_reason: null,
    voided_at: null,
    created_at: ts,
    updated_at: ts,
  };
  it("order line", () => {
    expect(orderLineSchema.safeParse(line).success).toBe(true);
    expect(orderLineSchema.safeParse({ ...line, menu_item_id: null }).success).toBe(true);
    expect(orderLineSchema.safeParse({ ...line, station: "patio" }).success).toBe(false);
    expect(orderLineSchema.safeParse({ ...line, quantity: 100 }).success).toBe(false);
    expect(orderLineSchema.safeParse({ ...line, status: "cooking" }).success).toBe(false);
  });
  it("payment", () => {
    const pay = {
      id,
      tenant_id: id,
      order_id: id,
      amount_minor: 1000,
      method: "card",
      client_key: key,
      created_by: id,
      created_at: ts,
      updated_at: ts,
      voided_by: null,
      void_reason: null,
      voided_at: null,
    };
    expect(paymentSchema.safeParse(pay).success).toBe(true);
    expect(paymentSchema.safeParse({ ...pay, amount_minor: 0 }).success).toBe(false);
    expect(paymentSchema.safeParse({ ...pay, method: "bitcoin" }).success).toBe(false);
  });
});

describe("input schemas", () => {
  it("open order: optional guest count 1-99", () => {
    expect(openOrderInputSchema.safeParse({ table_id: id }).success).toBe(true);
    expect(openOrderInputSchema.safeParse({ table_id: id, guest_count: 99 }).success).toBe(true);
    expect(openOrderInputSchema.safeParse({ table_id: id, guest_count: 100 }).success).toBe(false);
    expect(openOrderInputSchema.safeParse({ table_id: id, guest_count: 0 }).success).toBe(false);
    expect(openOrderInputSchema.safeParse({ table_id: "nope" }).success).toBe(false);
  });
  it("versioned writes need an expected version", () => {
    const v = { order_id: id, expected_version: 3 };
    for (const s of [cancelOrderInputSchema, closeOrderInputSchema, sendOrderInputSchema]) {
      expect(s.safeParse(v).success).toBe(true);
      expect(s.safeParse({ order_id: id }).success).toBe(false);
      expect(s.safeParse({ ...v, expected_version: 0 }).success).toBe(false);
    }
    expect(setGuestCountInputSchema.safeParse({ ...v, guest_count: 3 }).success).toBe(true);
    expect(setBillRequestedInputSchema.safeParse({ ...v, requested: false }).success).toBe(true);
    expect(setBillRequestedInputSchema.safeParse(v).success).toBe(false);
  });
  it("add line: quantity 1-99, note <= 140, client_key uuid", () => {
    const ok = { order_id: id, menu_item_id: id, quantity: 1, client_key: key };
    expect(addLineInputSchema.parse(ok).note).toBeNull();
    expect(addLineInputSchema.safeParse({ ...ok, quantity: 99 }).success).toBe(true);
    expect(addLineInputSchema.safeParse({ ...ok, quantity: 0 }).success).toBe(false);
    expect(addLineInputSchema.safeParse({ ...ok, quantity: 100 }).success).toBe(false);
    expect(addLineInputSchema.safeParse({ ...ok, quantity: 1.5 }).success).toBe(false);
    expect(addLineInputSchema.safeParse({ ...ok, note: "n".repeat(140) }).success).toBe(true);
    expect(addLineInputSchema.safeParse({ ...ok, note: "n".repeat(141) }).success).toBe(false);
    expect(addLineInputSchema.safeParse({ ...ok, client_key: "abc" }).success).toBe(false);
    expect(addLineInputSchema.safeParse({ ...ok, tenant_id: id }).success).toBe(true);
    expect("tenant_id" in addLineInputSchema.parse({ ...ok, tenant_id: id })).toBe(false);
  });
  it("edit and remove line", () => {
    expect(editLineInputSchema.safeParse({ line_id: id, quantity: 2 }).success).toBe(true);
    expect(editLineInputSchema.safeParse({ line_id: id, quantity: 0 }).success).toBe(false);
    expect(removeLineInputSchema.safeParse({ line_id: id }).success).toBe(true);
  });
  it("line and ticket status targets", () => {
    for (const status of ["preparing", "ready", "served"])
      expect(setLineStatusInputSchema.safeParse({ line_id: id, status }).success).toBe(true);
    for (const status of ["draft", "sent", "voided"])
      expect(setLineStatusInputSchema.safeParse({ line_id: id, status }).success).toBe(false);
    const t = { order_id: id, send_batch: 1, station: "bar" };
    expect(setTicketStatusInputSchema.safeParse({ ...t, status: "ready" }).success).toBe(true);
    expect(setTicketStatusInputSchema.safeParse({ ...t, status: "served" }).success).toBe(false);
    expect(bumpTicketInputSchema.safeParse(t).success).toBe(true);
    expect(bumpTicketInputSchema.safeParse({ ...t, send_batch: 0 }).success).toBe(false);
    expect(bumpTicketInputSchema.safeParse({ ...t, station: "patio" }).success).toBe(false);
  });
  it("void line and void payment need a reason of 1-200 characters", () => {
    expect(voidLineInputSchema.safeParse({ line_id: id, reason: "spilled" }).success).toBe(true);
    expect(voidLineInputSchema.safeParse({ line_id: id, reason: "   " }).success).toBe(false);
    expect(voidLineInputSchema.safeParse({ line_id: id, reason: "r".repeat(201) }).success).toBe(
      false,
    );
    expect(
      voidPaymentInputSchema.safeParse({ payment_id: id, reason: "r".repeat(200) }).success,
    ).toBe(true);
    expect(voidPaymentInputSchema.safeParse({ payment_id: id }).success).toBe(false);
  });
  it("record payment: positive integer amount, known method", () => {
    const ok = { order_id: id, amount_minor: 100, method: "cash", client_key: key };
    expect(recordPaymentInputSchema.safeParse(ok).success).toBe(true);
    expect(recordPaymentInputSchema.safeParse({ ...ok, amount_minor: 0 }).success).toBe(false);
    expect(recordPaymentInputSchema.safeParse({ ...ok, amount_minor: -5 }).success).toBe(false);
    expect(recordPaymentInputSchema.safeParse({ ...ok, amount_minor: 10.5 }).success).toBe(false);
    expect(recordPaymentInputSchema.safeParse({ ...ok, method: "crypto" }).success).toBe(false);
    expect(recordPaymentInputSchema.safeParse({ ...ok, client_key: "x" }).success).toBe(false);
  });
  it("set menu item available", () => {
    expect(
      setMenuItemAvailableInputSchema.safeParse({ item_id: id, available: false }).success,
    ).toBe(true);
    expect(setMenuItemAvailableInputSchema.safeParse({ item_id: id }).success).toBe(false);
  });
  it("category input defaults the station to kitchen", () => {
    expect(menuCategoryInputSchema.parse({ name: "Drinks" }).station).toBe("kitchen");
    expect(menuCategoryInputSchema.safeParse({ name: "Drinks", station: "bar" }).success).toBe(
      true,
    );
  });
});
