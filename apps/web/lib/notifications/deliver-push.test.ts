import { beforeEach, describe, expect, it, vi } from "vitest";

const N1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const N2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const R1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const E1 = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1";
const E2 = "dddddddd-dddd-4ddd-8ddd-ddddddddddd2";
const T1 = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
const T2 = "cccccccc-cccc-4ccc-8ccc-ccccccccccc2";
const T_DEMO = "cccccccc-cccc-4ccc-8ccc-ccccccccccc3";

type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({
  db: {
    notifications: [] as Row[],
    reservations: [] as Row[],
    tenants: [] as Row[],
    queue_entry_secrets: [] as Row[],
  },
  selects: [] as { table: string; columns: string }[],
  rpcs: [] as { fn: string; args: Record<string, unknown> }[],
  rpcError: null as null | { message: string },
}));

/** A tiny PostgREST fake: select/in/eq/update with the conditions deliver uses. */
function from(table: keyof typeof h.db) {
  const filters: ((r: Row) => boolean)[] = [];
  let patch: Row | null = null;
  const run = () => {
    const rows = h.db[table].filter((r) => filters.every((f) => f(r)));
    if (patch) for (const r of rows) Object.assign(r, patch);
    return { data: rows.map((r) => ({ ...r })), error: null };
  };
  const chain: Record<string, unknown> = {
    select: (c: string) => {
      h.selects.push({ table, columns: c });
      return chain;
    },
    update: (p: Row) => {
      patch = p;
      return chain;
    },
    in: (col: string, vals: unknown[]) => {
      filters.push((r) => vals.includes(r[col]));
      return chain;
    },
    eq: (col: string, val: unknown) => {
      filters.push((r) => r[col] === val);
      return chain;
    },
    is: (col: string, val: null) => {
      filters.push((r) => (r[col] ?? null) === val);
      return chain;
    },
    then: (resolve: (v: unknown) => unknown) => resolve(run()),
  };
  return chain;
}
const rpc = async (fn: string, args: Record<string, unknown>) => {
  h.rpcs.push({ fn, args });
  return { data: null, error: h.rpcError };
};

const mocks = vi.hoisted(() => ({
  email: vi.fn(),
  phone: vi.fn(),
  push: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: () => ({ from, rpc }) }));
vi.mock("./adapters", () => ({ ADAPTERS: { email: mocks.email, phone: mocks.phone } }));
vi.mock("./adapters/push", () => ({ pushAdapter: mocks.push }));

import { deliver } from "./deliver";

const GOOD_SUB = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  p256dh: `B${"A".repeat(86)}`,
  auth: "A".repeat(22),
};
const pushRow = (over: Row = {}): Row => ({
  id: N1,
  tenant_id: T1,
  reservation_id: null,
  queue_entry_id: E1,
  channel: "push",
  recipient: "push",
  template: "queue_called",
  params: { table_label: "12" },
  status: "queued",
  attempts: 0,
  last_error: null,
  sent_at: null,
  ...over,
});
const reservationRow = (over: Row = {}): Row => ({
  id: N2,
  tenant_id: T1,
  reservation_id: R1,
  queue_entry_id: null,
  channel: "email",
  recipient: "guest@example.com",
  template: "reservation_confirmed",
  params: {},
  status: "queued",
  attempts: 0,
  last_error: null,
  sent_at: null,
  ...over,
});
const secret = (over: Row = {}): Row => ({
  entry_id: E1,
  tenant_id: T1,
  push_subscription: { ...GOOD_SUB },
  ...over,
});

const VAPID = {
  VAPID_PUBLIC_KEY:
    "BPublicKeyPublicKeyPublicKeyPublicKeyPublicKeyPublicKeyPublicKeyPublicKeyPublicKeyPublicKeyPublicKe",
  VAPID_PRIVATE_KEY: "privateprivateprivateprivateprivateprivate",
  VAPID_SUBJECT: "mailto:ops@example.com",
};

beforeEach(() => {
  vi.clearAllMocks();
  h.selects.length = 0;
  h.rpcs.length = 0;
  h.rpcError = null;
  process.env.NEXT_PUBLIC_SITE_URL = "https://site.test";
  for (const [k, v] of Object.entries(VAPID)) process.env[k] = v;
  h.db.notifications = [pushRow()];
  h.db.queue_entry_secrets = [secret()];
  h.db.reservations = [
    { id: R1, tenant_id: T1, starts_at: "2027-01-10T18:00:00Z", party: 4, name: "Ana", note: null },
  ];
  h.db.tenants = [
    {
      id: T1,
      slug: "bistro",
      name: "Bistro",
      phone: null,
      timezone: "Europe/Bucharest",
      is_demo: false,
    },
    {
      id: T2,
      slug: "other",
      name: "Other",
      phone: null,
      timezone: "Europe/Bucharest",
      is_demo: false,
    },
    {
      id: T_DEMO,
      slug: "demo",
      name: "Demo",
      phone: null,
      timezone: "Europe/Bucharest",
      is_demo: true,
    },
  ];
  mocks.push.mockResolvedValue({ outcome: "sent" });
  mocks.email.mockResolvedValue({ outcome: "held", reason: "no_email_provider" });
  mocks.phone.mockResolvedValue({ outcome: "held", reason: "phone_stub" });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("deliver: queue push rows", () => {
  it("sends with the subscription from queue_entry_secrets, the VAPID keys and a rendered payload", async () => {
    const summary = await deliver([N1]);
    expect(summary).toEqual({ claimed: 1, sent: 1, held: 0, failed: 0 });
    expect(mocks.push).toHaveBeenCalledTimes(1);
    const [sub, payload, vapid] = mocks.push.mock.calls[0]!;
    expect(sub).toEqual(GOOD_SUB);
    expect(payload).toEqual({
      title: "Your table at Bistro is ready",
      body: "Table 12. Please come in.",
      url: "/r/bistro/queue",
    });
    expect(vapid).toEqual({
      subject: VAPID.VAPID_SUBJECT,
      publicKey: VAPID.VAPID_PUBLIC_KEY,
      privateKey: VAPID.VAPID_PRIVATE_KEY,
    });
    expect(h.db.notifications[0]).toMatchObject({ status: "sent", attempts: 1 });
    expect(h.db.notifications[0]?.sent_at).toEqual(expect.any(String));
  });

  it("has a body without a table when the call named none", async () => {
    h.db.notifications = [pushRow({ params: {} })];
    await deliver([N1]);
    expect(mocks.push.mock.calls[0]![1].body).toBe("Please come to the entrance.");
  });

  it("reads only the subscription column set of the secrets table, never the token hash", async () => {
    await deliver([N1]);
    const secretSelect = h.selects.find((s) => s.table === "queue_entry_secrets");
    expect(secretSelect?.columns).toBe("entry_id,tenant_id,push_subscription");
    for (const s of h.selects) {
      expect(s.columns).not.toContain("*");
      expect(s.columns).not.toContain("access_token_hash");
    }
  });

  it.each([["VAPID_PUBLIC_KEY"], ["VAPID_PRIVATE_KEY"], ["VAPID_SUBJECT"]])(
    "holds the row (and sends nothing) when %s is missing",
    async (name) => {
      delete process.env[name];
      const summary = await deliver([N1]);
      expect(summary).toMatchObject({ claimed: 1, held: 1, sent: 0, failed: 0 });
      expect(mocks.push).not.toHaveBeenCalled();
      expect(h.db.notifications[0]?.status).toBe("held");
    },
  );

  it("holds the row when the guest has no subscription any more", async () => {
    h.db.queue_entry_secrets = [secret({ push_subscription: null })];
    expect(await deliver([N1])).toMatchObject({ held: 1 });
    h.db.notifications = [pushRow()];
    h.db.queue_entry_secrets = [];
    expect(await deliver([N1])).toMatchObject({ held: 1 });
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("does not use a subscription that belongs to another tenant's entry", async () => {
    h.db.queue_entry_secrets = [secret({ tenant_id: T2 })];
    expect(await deliver([N1])).toMatchObject({ held: 1 });
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it.each([
    ["a host off the allowlist", { endpoint: "https://evil.example.com/x" }],
    ["an internal address", { endpoint: "https://169.254.169.254/latest" }],
    ["an http endpoint", { endpoint: "http://fcm.googleapis.com/x" }],
    ["a lookalike host", { endpoint: "https://fcm.googleapis.com.evil.test/x" }],
    ["a bad p256dh", { p256dh: "AAAA" }],
    ["a bad auth", { auth: "AAAA" }],
  ])("fails the row without sending for %s", async (_n, patch) => {
    h.db.queue_entry_secrets = [secret({ push_subscription: { ...GOOD_SUB, ...patch } })];
    expect(await deliver([N1])).toMatchObject({ claimed: 1, failed: 1, sent: 0 });
    expect(mocks.push).not.toHaveBeenCalled();
    expect(h.db.notifications[0]).toMatchObject({
      status: "failed",
      last_error: "subscription not allowed",
    });
    expect(h.rpcs).toEqual([]); // not a "gone" endpoint: the subscription is left alone
  });

  it.each([404, 410])("on a %s clears the subscription and fails the row", async (status) => {
    mocks.push.mockResolvedValue({
      outcome: "failed",
      error: `push service answered ${status}`,
      gone: true,
    });
    expect(await deliver([N1])).toMatchObject({ failed: 1 });
    expect(h.rpcs).toEqual([{ fn: "queue_clear_push_subscription", args: { p_entry_id: E1 } }]);
    expect(h.db.notifications[0]).toMatchObject({ status: "failed" });
  });

  it("fails without clearing on a timeout or another error", async () => {
    mocks.push.mockResolvedValue({ outcome: "failed", error: "push timed out" });
    expect(await deliver([N1])).toMatchObject({ failed: 1 });
    expect(h.rpcs).toEqual([]);
    expect(h.db.notifications[0]).toMatchObject({ status: "failed", last_error: "push timed out" });
  });

  it("still fails the row if clearing the subscription fails, and never throws", async () => {
    h.rpcError = { message: "x" };
    mocks.push.mockResolvedValue({ outcome: "failed", error: "gone", gone: true });
    await expect(deliver([N1])).resolves.toMatchObject({ failed: 1 });
    expect(h.db.notifications[0]?.status).toBe("failed");
  });

  it("turns an adapter exception into a failed row", async () => {
    mocks.push.mockRejectedValue(new Error("boom"));
    await expect(deliver([N1])).resolves.toMatchObject({ failed: 1 });
    expect(h.db.notifications[0]).toMatchObject({ status: "failed", last_error: "delivery_error" });
  });

  it("never sends twice: a second call and a racing call find no queued row", async () => {
    await deliver([N1]);
    expect((await deliver([N1])).claimed).toBe(0);
    h.db.notifications = [pushRow()];
    mocks.push.mockClear();
    const [a, b] = await Promise.all([deliver([N1]), deliver([N1])]);
    expect(a.claimed + b.claimed).toBe(1);
    expect(mocks.push).toHaveBeenCalledTimes(1);
  });

  it("fails a push row with no entry, or the wrong template", async () => {
    h.db.notifications = [pushRow({ queue_entry_id: null })];
    expect(await deliver([N1])).toMatchObject({ failed: 1 });
    h.db.notifications = [pushRow({ template: "reservation_confirmed" })];
    expect(await deliver([N1])).toMatchObject({ failed: 1 });
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("never puts the endpoint or the keys in last_error or a log", async () => {
    const log = vi.spyOn(console, "info");
    mocks.push.mockResolvedValue({ outcome: "failed", error: "push service answered 500" });
    h.db.queue_entry_secrets = [
      secret({ push_subscription: { ...GOOD_SUB, endpoint: GOOD_SUB.endpoint } }),
    ];
    delete process.env.VAPID_SUBJECT;
    await deliver([N1]);
    h.db.notifications = [pushRow()];
    process.env.VAPID_SUBJECT = VAPID.VAPID_SUBJECT;
    await deliver([N1]);
    const text = JSON.stringify([log.mock.calls, h.db.notifications]);
    expect(text).not.toContain("fcm.googleapis.com");
    expect(text).not.toContain(GOOD_SUB.p256dh);
  });
});

describe("deliver: the demo tenant", () => {
  it("sends a push (it reaches only the visitor's own browser)", async () => {
    h.db.notifications = [pushRow({ tenant_id: T_DEMO })];
    h.db.queue_entry_secrets = [secret({ tenant_id: T_DEMO })];
    expect(await deliver([N1])).toMatchObject({ sent: 1, held: 0 });
    expect(mocks.push).toHaveBeenCalledTimes(1);
    expect(mocks.push.mock.calls[0]![1].url).toBe("/r/demo/queue");
  });

  it("still holds email and phone rows of the demo tenant before any adapter", async () => {
    h.db.reservations[0]!.tenant_id = T_DEMO;
    h.db.notifications = [
      reservationRow({ tenant_id: T_DEMO }),
      reservationRow({ id: N1, tenant_id: T_DEMO, channel: "phone" }),
    ];
    expect(await deliver([N1, N2])).toMatchObject({ claimed: 2, held: 2, sent: 0 });
    expect(mocks.email).not.toHaveBeenCalled();
    expect(mocks.phone).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("holds a demo push row when there are no VAPID keys", async () => {
    delete process.env.VAPID_PRIVATE_KEY;
    h.db.notifications = [pushRow({ tenant_id: T_DEMO })];
    h.db.queue_entry_secrets = [secret({ tenant_id: T_DEMO })];
    expect(await deliver([N1])).toMatchObject({ held: 1 });
  });
});

describe("deliver: reservation rows are unaffected", () => {
  it("uses the email adapter and never reads the secrets table", async () => {
    h.db.notifications = [reservationRow()];
    h.db.queue_entry_secrets = [];
    expect(await deliver([N2])).toMatchObject({ claimed: 1, held: 1 });
    expect(mocks.email).toHaveBeenCalledTimes(1);
    expect(mocks.push).not.toHaveBeenCalled();
    expect(h.selects.some((s) => s.table === "queue_entry_secrets")).toBe(false);
  });

  it("handles a mixed batch: each row by its own path", async () => {
    h.db.notifications = [pushRow(), reservationRow()];
    mocks.email.mockResolvedValue({ outcome: "sent" });
    expect(await deliver([N1, N2])).toEqual({ claimed: 2, sent: 2, held: 0, failed: 0 });
    expect(mocks.push).toHaveBeenCalledTimes(1);
    expect(mocks.email).toHaveBeenCalledTimes(1);
  });

  it("fails a reservation row that has no reservation", async () => {
    h.db.notifications = [reservationRow({ reservation_id: null, queue_entry_id: E2 })];
    expect(await deliver([N2])).toMatchObject({ failed: 1 });
    expect(mocks.email).not.toHaveBeenCalled();
  });
});
