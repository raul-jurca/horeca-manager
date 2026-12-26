import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Spec 009 amendment 3, AC 11 and 19: the guest's private booking and queue pages load for a deactivated restaurant
 * through the exempt readers only. The anon client below records every database call; the pages use the real loaders.
 * A call to a reader that raises RS011 or QU010 for a deactivated restaurant fails the test.
 */
const TOKEN = "0123456789abcdef0123456789abcdef";
const NOW = "2027-01-10T18:00:00+00:00";

const m = vi.hoisted(() => ({
  rpcNames: [] as string[],
  deactivated: true,
  phone: "+40 21 555 0100" as string | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/supabase/public", () => ({
  createPublicClient: () => ({
    rpc: async (name: string) => {
      m.rpcNames.push(name);
      if (name === "reservation_lookup") {
        return {
          data: [
            {
              starts_at: "2027-01-12T18:00:00+00:00",
              ends_at: "2027-01-12T20:00:00+00:00",
              party: 2,
              first_name: "Ana",
              status: "booked",
              restaurant_name: "Bistro",
              restaurant_phone: m.phone,
            },
          ],
          error: null,
        };
      }
      if (name === "queue_live") {
        return {
          data: [
            {
              status: "waiting",
              queue_position: 2,
              groups_ahead: 1,
              party: 2,
              name: "Ana",
              joined_at: NOW,
              table_label: null,
              restaurant_name: "Bistro",
              restaurant_phone: m.phone,
            },
          ],
          error: null,
        };
      }
      // anything else is a reader the closed pages must not call: it would raise RS011 or QU010
      return { data: null, error: { message: "tenant_deactivated", code: "QU010" } };
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { deactivated_at: m.deactivated ? NOW : null },
            error: null,
          }),
        }),
      }),
    }),
  }),
}));
vi.mock("@/lib/tenant/get-tenant-profile", () => ({
  getTenantProfile: async () => ({
    slug: "bistro",
    timezone: "Europe/Bucharest",
    phone: "+40 99 999 9999",
  }),
}));
vi.mock("@/lib/tenant/get-tenant", () => ({
  getTenantBySlug: async () => ({ slug: "bistro", name: "Bistro", has_menu: true }),
}));
vi.mock("@/lib/routing/tenant-path.server", () => ({
  tenantHref: async (slug: string, path: string) => `/r/${slug}${path}`,
}));
vi.mock("@/lib/queue/push-config", () => ({ getPushConfig: () => ({ publicKey: null }) }));
vi.mock("@/lib/reservations/now", () => ({ requestNow: () => Date.parse(NOW) }));

import BookingLinkPage from "./book/[token]/page";
import QueueLivePage from "./queue/[token]/page";

const params = Promise.resolve({ tenant: "bistro", token: TOKEN });
type Element = { props: Record<string, unknown> };

beforeEach(() => {
  m.rpcNames.length = 0;
  m.deactivated = true;
  m.phone = "+40 21 555 0100";
});

describe("the booking link of a deactivated restaurant", () => {
  it("calls only reservation_lookup and is told the restaurant is closed", async () => {
    const el = (await BookingLinkPage({ params } as never)) as unknown as Element;
    expect(m.rpcNames).toEqual(["reservation_lookup"]);
    expect(el.props.closed).toBe(true);
    // the phone is the one reservation_lookup returned, not the profile's
    expect((el.props.booking as { restaurant_phone: string }).restaurant_phone).toBe(
      "+40 21 555 0100",
    );
  });

  it("is not closed for an active restaurant", async () => {
    m.deactivated = false;
    const el = (await BookingLinkPage({ params } as never)) as unknown as Element;
    expect(el.props.closed).toBe(false);
  });
});

describe("the queue live page of a deactivated restaurant", () => {
  it("calls only queue_live: no estimate inputs, no status, no areas", async () => {
    const el = (await QueueLivePage({ params } as never)) as unknown as Element;
    expect(m.rpcNames).toEqual(["queue_live"]);
    expect(el.props.closed).toBe(true);
    const initial = el.props.initial as { live: { restaurant_phone: string }; estimate: unknown };
    expect(initial.estimate).toBeNull();
    expect(initial.live.restaurant_phone).toBe("+40 21 555 0100");
    // no menu link: the menu page is closed
    expect(el.props.menuHref).toBeNull();
  });

  it("loads without a phone too", async () => {
    m.phone = null;
    const el = (await QueueLivePage({ params } as never)) as unknown as Element;
    expect(
      (el.props.initial as { live: { restaurant_phone: null } }).live.restaurant_phone,
    ).toBeNull();
  });

  it("reads the estimate inputs for an active restaurant, as before", async () => {
    m.deactivated = false;
    await QueueLivePage({ params } as never).catch(() => undefined);
    expect(m.rpcNames).toEqual(["queue_live", "queue_eta_inputs"]);
  });
});
