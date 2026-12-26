// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emitTenantChange } from "@/lib/realtime/channel";

const m = vi.hoisted(() => ({
  summary: vi.fn(),
  channel: vi.fn(),
  status: "live" as "live" | "connecting" | "offline",
}));

vi.mock("@/app/r/[tenant]/pos/requests/actions", () => ({
  getRequestsSummaryAction: m.summary,
}));
vi.mock("@/lib/realtime/use-tenant-channel", () => ({
  useTenantChannel: (opts: unknown) => {
    m.channel(opts);
    return m.status;
  },
}));

import {
  BADGE_REFRESH_MS,
  RequestsLive,
  RequestsNavBadge,
  resetRequestsLive,
  readOnlyMine,
  subscribeOnlyMine,
  useReportOpen,
  useRequestsSignal,
  writeOnlyMine,
} from "./RequestsLive";

const TENANT = "11111111-1111-4111-8111-111111111111";
const summary = (open: number) => ({
  ok: true,
  data: { open, calling: [], serverTime: "2026-12-26T12:00:00+00:00" },
});
const lastChannel = () =>
  m.channel.mock.calls.at(-1)![0] as {
    tenantId: string;
    topic: string;
    onChange: () => void;
    onSubscribed: () => void;
  };

function Probe({ onChange, onSubscribed }: { onChange: () => void; onSubscribed: () => void }) {
  const status = useRequestsSignal({ onChange, onSubscribed });
  const report = useReportOpen();
  return <button onClick={() => report(9)}>probe {status}</button>;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.status = "live";
  window.localStorage.clear();
  resetRequestsLive();
  m.summary.mockResolvedValue(summary(3));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("RequestsLive and the nav badge (AC 17, 24, 25)", () => {
  it("subscribes to tenant:<id>:requests once and shows the count as a number with a name", async () => {
    render(
      <>
        <RequestsLive slug="bistro" tenantId={TENANT} />
        <RequestsNavBadge />
      </>,
    );
    expect(lastChannel()).toMatchObject({ tenantId: TENANT, topic: "requests" });
    await act(async () => lastChannel().onSubscribed());
    expect(m.summary).toHaveBeenCalledWith("bistro");
    const badge = await screen.findByTestId("requests-badge");
    expect(badge.textContent).toBe("33 open"); // the visible number and its screen-reader name
    expect(screen.getByText("3 open").className).toContain("sr-only");
    expect(badge.querySelector("[aria-hidden='true']")?.textContent).toBe("3");
  });

  it("shows nothing at zero and before the first read", async () => {
    m.summary.mockResolvedValue(summary(0));
    render(
      <>
        <RequestsLive slug="bistro" tenantId={TENANT} />
        <RequestsNavBadge />
      </>,
    );
    expect(screen.queryByTestId("requests-badge")).toBeNull();
    await act(async () => lastChannel().onSubscribed());
    expect(screen.queryByTestId("requests-badge")).toBeNull();
  });

  it("reads again on every request signal and tells the listeners", async () => {
    const onChange = vi.fn();
    const onSubscribed = vi.fn();
    render(
      <>
        <RequestsLive slug="bistro" tenantId={TENANT} />
        <Probe onChange={onChange} onSubscribed={onSubscribed} />
        <RequestsNavBadge />
      </>,
    );
    m.summary.mockResolvedValue(summary(5));
    await act(async () => lastChannel().onChange());
    expect(onChange).toHaveBeenCalledTimes(1);
    expect((await screen.findByTestId("requests-badge")).textContent).toContain("5");
    await act(async () => lastChannel().onSubscribed());
    expect(onSubscribed).toHaveBeenCalledTimes(1);
  });

  it("reads again when the page that owns the orders channel announces a change", async () => {
    render(
      <>
        <RequestsLive slug="bistro" tenantId={TENANT} />
        <RequestsNavBadge />
      </>,
    );
    m.summary.mockClear();
    await act(async () => emitTenantChange("orders"));
    expect(m.summary).toHaveBeenCalledTimes(1);
    await act(async () => emitTenantChange("queue"));
    expect(m.summary).toHaveBeenCalledTimes(1);
  });

  it("looks again every minute, as the fallback", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    render(<RequestsLive slug="bistro" tenantId={TENANT} />);
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    m.summary.mockClear();
    await act(async () => void (await vi.advanceTimersByTimeAsync(BADGE_REFRESH_MS)));
    expect(m.summary).toHaveBeenCalledTimes(1);
  });

  it("keeps the last count when a read fails", async () => {
    render(
      <>
        <RequestsLive slug="bistro" tenantId={TENANT} />
        <RequestsNavBadge />
      </>,
    );
    await act(async () => lastChannel().onChange());
    m.summary.mockRejectedValue(new Error("offline"));
    await act(async () => lastChannel().onChange());
    expect((await screen.findByTestId("requests-badge")).textContent).toContain("3");
  });

  it("the screen can report the exact count it shows", async () => {
    render(
      <>
        <RequestsLive slug="bistro" tenantId={TENANT} />
        <Probe onChange={vi.fn()} onSubscribed={vi.fn()} />
        <RequestsNavBadge />
      </>,
    );
    await act(async () => screen.getByRole("button").click());
    expect((await screen.findByTestId("requests-badge")).textContent).toContain("9");
  });

  it("passes the channel status on, and clears everything when it unmounts", async () => {
    m.status = "connecting";
    const { unmount } = render(
      <>
        <RequestsLive slug="bistro" tenantId={TENANT} />
        <Probe onChange={vi.fn()} onSubscribed={vi.fn()} />
        <RequestsNavBadge />
      </>,
    );
    expect(screen.getByRole("button").textContent).toBe("probe connecting");
    await act(async () => lastChannel().onChange());
    unmount();
    render(<RequestsNavBadge />);
    expect(screen.queryByTestId("requests-badge")).toBeNull();
  });
});

describe("without RequestsLive", () => {
  it("the badge and the signal do nothing", () => {
    const onChange = vi.fn();
    render(
      <>
        <Probe onChange={onChange} onSubscribed={vi.fn()} />
        <RequestsNavBadge />
      </>,
    );
    expect(screen.getByRole("button").textContent).toBe("probe ");
    expect(screen.queryByTestId("requests-badge")).toBeNull();
    expect(m.channel).not.toHaveBeenCalled();
  });
});

describe("only-mine store (AC 21)", () => {
  it("is off by default and remembered per scope", () => {
    expect(readOnlyMine("t:u1")).toBe(false);
    writeOnlyMine("t:u1", true);
    expect(readOnlyMine("t:u1")).toBe(true);
    expect(readOnlyMine("t:u2")).toBe(false);
    writeOnlyMine("t:u1", false);
    expect(readOnlyMine("t:u1")).toBe(false);
  });

  it("tells subscribers on a write", () => {
    const cb = vi.fn();
    const off = subscribeOnlyMine(cb);
    writeOnlyMine("t:u1", true);
    expect(cb).toHaveBeenCalledTimes(1);
    off();
  });

  it("still works for the page's life when storage is blocked", () => {
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    writeOnlyMine("t:blocked", true);
    expect(readOnlyMine("t:blocked")).toBe(true);
    get.mockRestore();
    set.mockRestore();
  });
});
