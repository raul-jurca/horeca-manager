import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const host = vi.hoisted(() => ({ value: "localhost:3000" }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: host.value }) }));

import { menuTabHrefs } from "./menu-tab-hrefs";

describe("menuTabHrefs", () => {
  it("keeps the tenant in path mode", async () => {
    host.value = "localhost:3000";
    expect(await menuTabHrefs("bistro")).toEqual({
      products: "/r/bistro/manage/menu",
      publicPage: "/r/bistro/manage/menu/public",
    });
  });
});
