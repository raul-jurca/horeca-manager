// Tests for the /pos section (issue #10). See Appendix A of docs/plans/001-foundation.md.
//
// The layout is loaded with a dynamic import through a variable.
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
vi.mock("@/components/staff/StaffHeader", () => ({
  StaffHeader: function StaffHeader() {
    return null;
  },
}));

import { StaffHeader } from "@/components/staff/StaffHeader";

type LayoutModule = {
  default: (props: {
    children: ReactNode;
    params: Promise<{ tenant: string }>;
  }) => Promise<ReactElement<{ children: ReactElement[] }>>;
  instant: unknown;
};

const layoutPath = "./layout";
const loadLayout = () => import(/* @vite-ignore */ layoutPath) as Promise<LayoutModule>;

const tenant = { id: "t-1", slug: "bistro", name: "Bistro", timezone: "Europe/Bucharest" };
const user = { id: "u-1", email: "waiter@bistro.demo" };

const child = <p>child content</p>;

async function render(slug = "bistro") {
  const { default: PosLayout } = await loadLayout();
  return PosLayout({ children: child, params: Promise.resolve({ tenant: slug }) });
}

function parts(tree: ReactElement<{ children: ReactElement[] }>) {
  const [header, main] = tree.props.children as [ReactElement<object>, ReactElement<object>];
  return { header, main };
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
      return { tenant, user, role: "waiter", planCode: "service", features: ["pos"] };
    });
  });

  it("opts out of instant prerendering with `instant = false`", async () => {
    expect((await loadLayout()).instant).toBe(false);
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
    m.requireMember.mockResolvedValue({ tenant, user, role: "waiter", features: ["kds"] });
    await expect(render()).resolves.toBeDefined();
    m.requireMember.mockResolvedValue({ tenant, user, role: "waiter", features: ["menu_admin"] });
    await expect(render()).rejects.toThrow("FORBIDDEN");
  });

  it("the page needs pos itself: a kds-only plan gets a 403", async () => {
    m.requireMember.mockResolvedValue({ tenant, user, role: "waiter", features: ["kds"] });
    const { default: Page } = await import("./page");
    await expect(Page({ params: Promise.resolve({ tenant: "bistro" }) } as never)).rejects.toThrow(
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

  it("renders StaffHeader with tenant name, slug, user email and role", async () => {
    const { header } = parts(await render());
    expect(header.type).toBe(StaffHeader);
    expect(header.props).toEqual({
      tenantName: "Bistro",
      tenantSlug: "bistro",
      userEmail: "waiter@bistro.demo",
      role: "waiter",
    });
  });

  it("accepts a user without an email (userEmail null)", async () => {
    m.requireMember.mockResolvedValue({
      tenant,
      user: { id: "u-1", email: null },
      role: "staff",
      features: ["pos"],
    });
    const { header } = parts(await render());
    expect(header.props).toMatchObject({ userEmail: null, role: "staff" });
  });

  it("renders the children inside a <main>", async () => {
    const { main } = parts(await render());
    expect(main.type).toBe("main");
    expect((main.props as { children: unknown }).children).toBe(child);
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

import PosPage, { metadata as pageMetadata } from "./page";
import PosLoading from "./loading";

describe("/pos page.tsx", () => {
  let html = "";
  beforeAll(async () => {
    m.requireMember.mockResolvedValue({ tenant, user, role: "waiter", features: ["pos"] });
    html = renderToStaticMarkup(
      await PosPage({ params: Promise.resolve({ tenant: "bistro" }) } as never),
    );
  });

  it("renders an <h1> with the text 'POS'", () => {
    expect(html).toMatch(/<h1[^>]*>POS<\/h1>/);
  });

  it("renders the placeholder paragraph", () => {
    expect(html).toMatch(/<p[^>]*>Table map, orders and bills arrive in phase 3\.<\/p>/);
  });

  it("exports noindex metadata with title 'POS'", () => {
    expect(pageMetadata).toMatchObject({ title: "POS", robots: { index: false } });
  });
});

describe("/pos loading.tsx", () => {
  it("renders a loading indicator with aria-busy='true'", () => {
    const el = PosLoading() as ReactElement<{ "aria-busy": string; role: string }>;
    expect(el.props["aria-busy"]).toBe("true");
    expect(el.props.role).toBe("status");
  });
});
