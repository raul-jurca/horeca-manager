import { beforeEach, describe, expect, it, vi } from "vitest";

const N1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const N2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const R1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const T1 = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
const T_DEMO = "cccccccc-cccc-4ccc-8ccc-ccccccccccc2";

type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({
  db: { notifications: [] as Row[], reservations: [] as Row[], tenants: [] as Row[] },
  updates: [] as { id: unknown; patch: Row }[],
  selects: [] as { table: string; columns: string }[],
  failUpdate: false,
}));

/** A tiny PostgREST fake: select/in/eq/update with the conditions deliver uses. */
function from(table: "notifications" | "reservations" | "tenants") {
  const filters: ((r: Row) => boolean)[] = [];
  let patch: Row | null = null;
  let columns = "";
  const run = () => {
    const rows = h.db[table].filter((r) => filters.every((f) => f(r)));
    if (patch) {
      for (const r of rows) {
        Object.assign(r, patch);
        h.updates.push({ id: r.id, patch: { ...patch } });
      }
    }
    return {
      data: rows.map((r) => ({ ...r })),
      error: h.failUpdate && patch ? { message: "x" } : null,
    };
  };
  const chain: Record<string, unknown> = {
    select: (c: string) => {
      columns = c;
      h.selects.push({ table, columns });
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

const adapters = vi.hoisted(() => ({ email: vi.fn(), phone: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: () => ({ from }) }));
vi.mock("./adapters", () => ({ ADAPTERS: adapters }));

import { deliver } from "./deliver";

const notification = (over: Row = {}): Row => ({
  id: N1,
  tenant_id: T1,
  reservation_id: R1,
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

beforeEach(() => {
  vi.clearAllMocks();
  h.updates.length = 0;
  h.selects.length = 0;
  h.failUpdate = false;
  h.db.notifications = [notification()];
  h.db.reservations = [
    { id: R1, tenant_id: T1, starts_at: "2027-01-10T18:00:00Z", party: 4, name: "Ana", note: null },
  ];
  h.db.tenants = [
    {
      id: T1,
      slug: "bistro",
      name: "Bistro",
      phone: "+40211234567",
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
  adapters.email.mockResolvedValue({ outcome: "held", reason: "no_email_provider" });
  adapters.phone.mockResolvedValue({ outcome: "held", reason: "phone_stub" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("deliver", () => {
  it("claims a queued row, counts the attempt and records the adapter result", async () => {
    const summary = await deliver([N1]);
    expect(summary).toEqual({ claimed: 1, sent: 0, held: 1, failed: 0 });
    expect(h.updates[0]).toEqual({ id: N1, patch: { status: "sending", attempts: 1 } });
    expect(h.db.notifications[0]).toMatchObject({ status: "held", attempts: 1 });
  });

  it("never claims a redacted row (spec 007 AC 4)", async () => {
    h.db.notifications = [
      notification({ recipient: null, params: {}, redacted_at: "2027-01-11T00:00:00Z" }),
    ];
    const summary = await deliver([N1]);
    expect(summary).toEqual({ claimed: 0, sent: 0, held: 0, failed: 0 });
    expect(h.updates).toEqual([]);
    expect(adapters.email).not.toHaveBeenCalled();
  });

  it("fails the row with a code, and logs the cause, when NEXT_PUBLIC_SITE_URL is unusable", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "not a url");
    try {
      await deliver([N1]);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(h.db.notifications[0]).toMatchObject({
      status: "failed",
      last_error: "site_url_not_configured",
    });
    expect(adapters.email).not.toHaveBeenCalled();
    expect(vi.mocked(console.error).mock.calls.flat().join(" ")).toContain(
      "NEXT_PUBLIC_SITE_URL is invalid",
    );
  });

  it("never sends a row that was held before a provider existed (spec 007 AC 19)", async () => {
    h.db.notifications = [
      notification({ status: "held" }),
      notification({ id: N2, status: "failed" }),
    ];
    const summary = await deliver([N1, N2]);
    expect(summary).toEqual({ claimed: 0, sent: 0, held: 0, failed: 0 });
    expect(adapters.email).not.toHaveBeenCalled();
    expect(h.db.notifications.map((r) => r.status)).toEqual(["held", "failed"]);
  });

  it("marks a row sent with sent_at when the adapter sends", async () => {
    adapters.email.mockResolvedValue({ outcome: "sent" });
    await deliver([N1]);
    expect(h.db.notifications[0]).toMatchObject({ status: "sent", attempts: 1 });
    expect(h.db.notifications[0]?.sent_at).toEqual(expect.any(String));
  });

  it("records a failure with a bounded last_error", async () => {
    adapters.email.mockResolvedValue({ outcome: "failed", error: "x".repeat(900) });
    await deliver([N1]);
    expect(h.db.notifications[0]?.status).toBe("failed");
    expect((h.db.notifications[0]?.last_error as string).length).toBe(500);
  });

  it("turns an adapter exception into a failed row and never throws", async () => {
    adapters.email.mockRejectedValue(new Error("boom"));
    await expect(deliver([N1])).resolves.toMatchObject({ failed: 1 });
    // a code, not the exception's text
    expect(h.db.notifications[0]).toMatchObject({ status: "failed", last_error: "delivery_error" });
  });

  it("never sends twice: a second call finds no queued row", async () => {
    adapters.email.mockResolvedValue({ outcome: "sent" });
    await deliver([N1]);
    const again = await deliver([N1]);
    expect(again.claimed).toBe(0);
    expect(adapters.email).toHaveBeenCalledTimes(1);
  });

  it("never sends twice when two calls race for the same row", async () => {
    adapters.email.mockResolvedValue({ outcome: "sent" });
    const [a, b] = await Promise.all([deliver([N1]), deliver([N1])]);
    expect(a.claimed + b.claimed).toBe(1);
    expect(adapters.email).toHaveBeenCalledTimes(1);
  });

  it("sends only the ids it was given", async () => {
    h.db.notifications.push(notification({ id: N2 }));
    await deliver([N1]);
    expect(h.db.notifications.find((n) => n.id === N2)).toMatchObject({
      status: "queued",
      attempts: 0,
    });
  });

  it("skips rows that are not queued (sent, held, failed, sending)", async () => {
    h.db.notifications = ["sent", "held", "failed", "sending"].map((status, i) =>
      notification({ id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaab${i}`, status }),
    );
    const ids = h.db.notifications.map((n) => n.id as string);
    expect((await deliver(ids)).claimed).toBe(0);
    expect(adapters.email).not.toHaveBeenCalled();
  });

  it("writes only status, attempts, last_error and sent_at", async () => {
    adapters.email.mockResolvedValue({ outcome: "failed", error: "e" });
    await deliver([N1]);
    const allowed = new Set(["status", "attempts", "last_error", "sent_at"]);
    for (const u of h.updates)
      for (const k of Object.keys(u.patch)) expect(allowed.has(k)).toBe(true);
  });

  it("reads the reservation with explicit columns, never the token hash", async () => {
    await deliver([N1]);
    for (const s of h.selects) {
      expect(s.columns).not.toContain("*");
      expect(s.columns).not.toContain("manage_token_hash");
    }
  });

  it("holds every row of a demo tenant before any adapter runs, whatever the channel", async () => {
    h.db.reservations[0]!.tenant_id = T_DEMO;
    h.db.notifications = [
      notification({ tenant_id: T_DEMO }),
      notification({ id: N2, tenant_id: T_DEMO, channel: "phone" }),
    ];
    adapters.email.mockResolvedValue({ outcome: "sent" });
    adapters.phone.mockResolvedValue({ outcome: "sent" });
    const summary = await deliver([N1, N2]);
    expect(summary).toMatchObject({ claimed: 2, sent: 0, held: 2 });
    expect(adapters.email).not.toHaveBeenCalled();
    expect(adapters.phone).not.toHaveBeenCalled();
    expect(h.db.notifications.every((n) => n.status === "held")).toBe(true);
  });

  it("re-holds a demo row that was moved back to queued", async () => {
    h.db.reservations[0]!.tenant_id = T_DEMO;
    h.db.notifications = [notification({ tenant_id: T_DEMO, status: "held" })];
    h.db.notifications[0]!.status = "queued";
    await deliver([N1]);
    expect(h.db.notifications[0]?.status).toBe("held");
    expect(adapters.email).not.toHaveBeenCalled();
  });

  it("fails a row whose reservation belongs to another tenant", async () => {
    h.db.reservations[0]!.tenant_id = T_DEMO;
    await deliver([N1]);
    expect(h.db.notifications[0]?.status).toBe("failed");
    expect(adapters.email).not.toHaveBeenCalled();
  });

  it("routes by channel", async () => {
    h.db.notifications = [notification({ channel: "phone" })];
    await deliver([N1]);
    expect(adapters.phone).toHaveBeenCalledTimes(1);
    expect(adapters.email).not.toHaveBeenCalled();
  });

  it("puts the private link only where the caller passed one", async () => {
    h.db.notifications.push(notification({ id: N2 }));
    await deliver([N1, N2], { links: { [N1]: "https://x.test/r/bistro/book/abc" } });
    const first = adapters.email.mock.calls.find((c) => c[0].rendered.text.includes("book/abc"));
    const withoutLink = adapters.email.mock.calls.filter(
      (c) => !c[0].rendered.text.includes("book/abc"),
    );
    expect(first).toBeTruthy();
    expect(withoutLink).toHaveLength(1);
  });

  it("ignores malformed ids and an empty list", async () => {
    expect(await deliver(["nope", ""])).toMatchObject({ claimed: 0 });
    expect(await deliver([])).toMatchObject({ claimed: 0 });
  });
});
