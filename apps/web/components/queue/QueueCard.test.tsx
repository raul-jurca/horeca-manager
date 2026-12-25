// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { queueError } from "@/lib/queue/errors";
import { inputs, statusSnapshot } from "./fixtures";

vi.mock("server-only", () => ({}));
const getPublicQueue = vi.fn();
vi.mock("@/lib/queue/public-loaders", () => ({
  getPublicQueue: (...a: unknown[]) => getPublicQueue(...a),
}));
vi.mock("@/lib/routing/tenant-path.server", () => ({
  tenantHref: async (slug: string, path: string) => `/r/${slug}${path}`,
}));

import { QueueCard } from "./QueueCard";

const ok = (over: Partial<ReturnType<typeof statusSnapshot>["status"]> = {}, i = inputs()) => ({
  ok: true,
  data: { status: { ...statusSnapshot().status, ...over }, areas: [], inputs: i, estimates: [] },
});
const show = async () => render(await QueueCard({ slug: "bistro" }));

beforeEach(() => vi.clearAllMocks());

describe("QueueCard", () => {
  it("shows the wait for 2, the groups waiting and the way in", async () => {
    getPublicQueue.mockResolvedValue(ok({ groups: 3 }));
    await show();
    expect(screen.getByRole("heading", { name: "Queue now" })).toBeTruthy();
    expect(screen.getByText("About 20 min for 2")).toBeTruthy();
    expect(screen.getByText("3 groups waiting")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Join the queue" }).getAttribute("href")).toBe(
      "/r/bistro/queue",
    );
  });

  it("says a table is free now", async () => {
    getPublicQueue.mockResolvedValue(
      ok({}, inputs({ tables: [{ capacity: 4, area_id: null, free_at: null }] })),
    );
    await show();
    expect(screen.getByText("A table is free now")).toBeTruthy();
  });

  it.each([
    ["not accepting", ok({ accepting: false })],
    ["closed", ok({ open_now: false })],
    ["not in the plan", { ok: false, error: queueError("feature_not_in_plan", "queue") }],
    ["a read error", { ok: false, error: queueError("internal") }],
  ])("is hidden when %s", async (_n, result) => {
    getPublicQueue.mockResolvedValue(result);
    const { container } = await show();
    expect(container.textContent).toBe("");
  });
});
