// Test-first for the product owner (issue #10). Remove `.skip` once layout.tsx exists.
// See Appendix A of docs/plans/001-foundation.md.
//
// The layout is loaded with a dynamic import through a variable so that this file
// type-checks and runs while `./layout` does not exist yet. Once layout.tsx is in
// place you may keep it as is, or switch to a static `import PosLayout, { instant }
// from "./layout"`.
import type { ReactElement, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  calls: [] as string[],
  connection: vi.fn(),
  requireMember: vi.fn(),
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

// TODO(owner): remove `.skip` once layout.tsx exists.
describe.skip("PosLayout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.calls.length = 0;
    m.connection.mockImplementation(async () => {
      m.calls.push("connection");
    });
    m.requireMember.mockImplementation(async () => {
      m.calls.push("requireMember");
      return { tenant, user, role: "waiter" };
    });
  });

  it("opts out of instant prerendering with `instant = false`", async () => {
    expect((await loadLayout()).instant).toBe(false);
  });

  it("awaits connection() before requireMember", async () => {
    await render();
    expect(m.calls).toEqual(["connection", "requireMember"]);
  });

  it("resolves params and calls requireMember(slug, undefined, { next: '/pos' })", async () => {
    await render("bistro");
    expect(m.requireMember).toHaveBeenCalledTimes(1);
    expect(m.requireMember).toHaveBeenCalledWith("bistro", undefined, { next: "/pos" });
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
    m.requireMember.mockResolvedValue({ tenant, user: { id: "u-1", email: null }, role: "staff" });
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

// Test-first todos for the other /pos files (T7-PO steps 2 and 3).
describe("/pos page.tsx", () => {
  it.todo("renders an <h1> with the text 'POS'");
  it.todo("renders the placeholder paragraph 'Table map, orders and bills arrive in phase 3.'");
  it.todo("exports metadata with title 'POS'");
});

describe("/pos loading.tsx", () => {
  it.todo("renders a loading indicator with aria-busy='true'");
});
