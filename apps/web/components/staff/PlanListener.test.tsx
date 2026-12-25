// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  refresh: vi.fn(),
  hook: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: m.refresh }) }));
vi.mock("@/lib/realtime/use-tenant-channel", () => ({ useTenantChannel: m.hook }));

import { PlanListener } from "./PlanListener";

const TENANT = "11111111-1111-4111-8111-111111111111";
type Opts = { tenantId: string; topic: string; onChange: () => void; onSubscribed: () => void };
const opts = () => m.hook.mock.lastCall![0] as Opts;

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("PlanListener", () => {
  it("listens on the plan topic of its tenant", () => {
    render(<PlanListener tenantId={TENANT} />);
    expect(opts()).toMatchObject({ tenantId: TENANT, topic: "plan" });
  });

  it("refreshes the router on a plan message", () => {
    render(<PlanListener tenantId={TENANT} />);
    opts().onChange();
    expect(m.refresh).toHaveBeenCalledTimes(1);
  });

  it("skips the first subscription and refreshes after a resubscribe", () => {
    render(<PlanListener tenantId={TENANT} />);
    opts().onSubscribed();
    expect(m.refresh).not.toHaveBeenCalled();
    opts().onSubscribed();
    expect(m.refresh).toHaveBeenCalledTimes(1);
  });
});
