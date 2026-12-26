// Tests for the /pos section (issue #10). See Appendix A of docs/plans/001-foundation.md.
//
// The layout is loaded with a dynamic import through a variable.
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  calls: [] as string[],
  connection: vi.fn(),
  requireMember: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  forbidden: () => {
    throw new Error("FORBIDDEN");
  },
}));
vi.mock("next/server", () => ({ connection: m.connection }));
vi.mock("@/lib/auth/require-member", () => ({ requireMember: m.requireMember }));
vi.mock("@/app/r/[tenant]/pos/requests/actions", () => ({ getRequestsSummaryAction: vi.fn() }));
vi.mock("@/components/pos/TableMap", () => ({ TableMap: () => null }));
vi.mock("@/components/pos/order-rules", () => ({ roleMayWrite: () => true }));
vi.mock("@/lib/pos/get-pos-snapshot", () => ({ getPosSnapshot: vi.fn() }));
vi.mock("@/lib/routing/tenant-path.server", () => ({
  tenantHref: vi.fn(async (slug: string, path: string) => `/r/${slug}${path}`),
}));
vi.mock("@/components/staff/StaffHeader", () => ({
  StaffHeader: function StaffHeader() {
    return null;
  },
}));

import { DemoPlanSwitch } from "@/components/staff/DemoPlanSwitch";
import { PlanListener } from "@/components/staff/PlanListener";
import { StaffHeader } from "@/components/staff/StaffHeader";
import { OfflineGate } from "@/components/pos/offline/OfflineGate";
import { OfflineController } from "@/components/pos/offline/OfflineProvider";
import { RequestsLive } from "@/components/requests/RequestsLive";

type LayoutModule = {
  default: (props: {
    children: ReactNode;
    params: Promise<{ tenant: string }>;
  }) => Promise<ReactElement<{ children: (ReactElement<object> | null)[] }>>;
  instant: unknown;
  metadata: unknown;
};

const layoutPath = "./layout";
const loadLayout = () => import(/* @vite-ignore */ layoutPath) as Promise<LayoutModule>;

const tenant = { id: "t-1", slug: "bistro", name: "Bistro", timezone: "Europe/Bucharest" };
const user = { id: "u-1", email: "waiter@bistro.demo" };
const displayName = "Andrei Popa";

const child = <p>child content</p>;

async function render(slug = "bistro") {
  const { default: PosLayout } = await loadLayout();
  return PosLayout({ children: child, params: Promise.resolve({ tenant: slug }) });
}

function parts(tree: ReactElement<{ children: (ReactElement<object> | null)[] }>) {
  const kids = tree.props.children.filter((k): k is ReactElement<object> => k !== null);
  const header = kids.find((k) => k.type === StaffHeader)!;
  const main = kids.find((k) => k.type === "main")!;
  return { header, main, kids };
}

describe("PosLayout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.calls.length = 0;
    m.connection.mockImplementation(async () => {
      m.calls.push("connection");
    });
    m.requireMember.mockImplementation(async () => {
      m.calls.push("requireMember");
      return { tenant, user, displayName, role: "waiter", planCode: "service", features: ["pos"] };
    });
  });

  it("opts out of instant prerendering with `instant = false`", async () => {
    expect((await loadLayout()).instant).toBe(false);
  });

  it("has a static noindex title, and links the staff manifest in the host form of the request (spec 007 AC 26)", async () => {
    expect((await loadLayout()).metadata).toMatchObject({ title: "POS", robots: { index: false } });
    const { kids } = parts(await render());
    const hrefs = kids
      .filter((k) => k.type === "link")
      .map((k) => k.props as { rel: string; href: string });
    expect(hrefs).toContainEqual({ rel: "manifest", href: "/r/bistro/manifest.webmanifest" });
    expect(hrefs.map((h) => h.rel)).toContain("apple-touch-icon");
  });

  it("awaits connection() before requireMember", async () => {
    await render();
    expect(m.calls).toEqual(["connection", "requireMember"]);
  });

  it("resolves params and calls requireMember(slug, undefined, { next: '/pos' }) through requireFeature", async () => {
    await render("bistro");
    expect(m.requireMember).toHaveBeenCalledTimes(1);
    expect(m.requireMember).toHaveBeenCalledWith("bistro", undefined, { next: "/pos" });
  });

  it("admits a plan with either pos or kds (the stations share this layout) and 403s without both", async () => {
    m.requireMember.mockResolvedValue({
      tenant,
      user,
      displayName,
      role: "waiter",
      features: ["kds"],
    });
    await expect(render()).resolves.toBeDefined();
    m.requireMember.mockResolvedValue({
      tenant,
      user,
      displayName,
      role: "waiter",
      features: ["menu_admin"],
    });
    await expect(render()).rejects.toThrow("FORBIDDEN");
  });

  it("the page needs pos itself: a kds-only plan gets a 403", async () => {
    m.requireMember.mockResolvedValue({
      tenant,
      user,
      displayName,
      role: "waiter",
      features: ["kds"],
    });
    const { default: Page } = await import("./page");
    // The page has no Suspense of its own (`loading.tsx` is the placeholder), so the gate runs in the page.
    await expect(Page({ params: Promise.resolve({ tenant: "bistro" }) })).rejects.toThrow(
      "FORBIDDEN",
    );
  });

  it("passes the slug from params, not a hard-coded one", async () => {
    await render("other-place");
    expect(m.requireMember.mock.calls[0]?.[0]).toBe("other-place");
  });

  it("does not restrict by role (second argument is undefined)", async () => {
    await render();
    expect(m.requireMember.mock.calls[0]?.[1]).toBeUndefined();
  });

  it("renders StaffHeader with tenant name, slug, display name and role", async () => {
    const { header } = parts(await render());
    expect(header.type).toBe(StaffHeader);
    expect(header.props).toEqual({
      tenantName: "Bistro",
      tenantSlug: "bistro",
      displayName: "Andrei Popa",
      role: "waiter",
      features: ["pos"],
      offlineScope: { tenantId: "t-1", userId: "u-1" },
    });
  });

  it("mounts the offline queue of this user beside the page, never around it (spec 007 AC 32)", async () => {
    const { kids } = parts(await render());
    expect(kids.find((k) => k.type === OfflineController)?.props).toEqual({
      slug: "bistro",
      tenantId: "t-1",
      userId: "u-1",
      loginHref: "/r/bistro/login?next=%2Fpos",
    });
    expect(kids.find((k) => k.type === OfflineGate)?.props).toEqual({ targetId: "pos-main" });
  });

  it("mounts the requests subscriber beside the page for owner, manager and waiter with guest_requests (spec 008 AC 17, 24)", async () => {
    for (const role of ["owner", "manager", "waiter"]) {
      m.requireMember.mockResolvedValue({
        tenant,
        user,
        displayName,
        role,
        planCode: "full",
        features: ["pos", "guest_requests"],
      });
      const { kids } = parts(await render());
      expect(kids.find((k) => k.type === RequestsLive)?.props).toEqual({
        slug: "bistro",
        tenantId: "t-1",
      });
    }
  });

  it("does not mount it for a host or kitchen, nor on a plan without guest_requests", async () => {
    for (const [role, features] of [
      ["host", ["pos", "guest_requests"]],
      ["kitchen", ["pos", "kds", "guest_requests"]],
      ["waiter", ["pos"]],
    ] as const) {
      m.requireMember.mockResolvedValue({
        tenant,
        user,
        displayName,
        role,
        planCode: "full",
        features,
      });
      const { kids } = parts(await render());
      expect(kids.some((k) => k.type === RequestsLive)).toBe(false);
    }
  });

  it("mounts the plan listener for the tenant, and the plan dropdown only on the demo tenant", async () => {
    const real = parts(await render());
    expect(real.kids.find((k) => k.type === PlanListener)?.props).toEqual({ tenantId: "t-1" });
    expect(real.kids.some((k) => k.type === DemoPlanSwitch)).toBe(false);

    m.requireMember.mockResolvedValue({
      tenant: { ...tenant, is_demo: true },
      user,
      displayName,
      role: "waiter",
      planCode: "service",
      features: ["pos"],
    });
    const demo = parts(await render());
    expect(demo.kids.find((k) => k.type === DemoPlanSwitch)?.props).toEqual({
      tenantSlug: "bistro",
      currentPlan: "service",
    });
  });

  it("offers kitchen no plan dropdown, even on the demo tenant (the database refuses it)", async () => {
    m.requireMember.mockResolvedValue({
      tenant: { ...tenant, is_demo: true },
      user,
      displayName,
      role: "kitchen",
      planCode: "service",
      features: ["pos", "kds"],
    });
    const demo = parts(await render());
    expect(demo.kids.some((k) => k.type === DemoPlanSwitch)).toBe(false);
    expect(demo.header.props).toMatchObject({ role: "kitchen" });
  });

  it("renders the children directly inside the <main> the offline gate marks", async () => {
    const { main } = parts(await render());
    expect(main.type).toBe("main");
    expect(main.props).toMatchObject({ id: "pos-main", children: child });
  });

  it.each([
    ["redirect", new Error("REDIRECT:/r/bistro/login?next=%2Fpos")],
    ["forbidden", new Error("FORBIDDEN")],
    ["notFound", new Error("NEXT_NOT_FOUND")],
  ])("propagates the %s thrown by requireMember", async (_name, error) => {
    m.requireMember.mockRejectedValue(error);
    await expect(render()).rejects.toBe(error);
  });

  it("does not build a StaffHeader when requireMember throws", async () => {
    m.requireMember.mockRejectedValue(new Error("FORBIDDEN"));
    let tree: unknown;
    await render().then(
      (t) => (tree = t),
      () => undefined,
    );
    expect(tree).toBeUndefined();
  });
});

import { instant as pageInstant, metadata as pageMetadata } from "./page";
import PosLoading from "./loading";

describe("/pos page.tsx", () => {
  it("opts out of instant validation like the layout", () => {
    expect(pageInstant).toBe(false);
  });

  it("exports noindex metadata with title 'POS'", () => {
    expect(pageMetadata).toMatchObject({ title: "POS", robots: { index: false } });
  });
});

describe("/pos loading.tsx", () => {
  it("is the one placeholder: a busy region with a status label and the table map skeleton", () => {
    const html = renderToStaticMarkup(PosLoading());
    expect(html).toMatch(/aria-busy="true"/);
    expect(html).toMatch(/role="status"[^>]*>Loading tables…/);
    expect(html).toMatch(/data-testid="skeleton-map-viewport"/);
  });
});
