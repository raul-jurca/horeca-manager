// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queueError } from "@/lib/queue/errors";
import { readStoredEntry, storeEntry } from "@/lib/queue/guest-storage";
import type { LiveSnapshot } from "@/lib/queue/poll-fetch";
import { TOKEN, clearPushSupport, liveSnapshot, setPushSupport } from "./fixtures";

const leaveQueue = vi.fn();
const subscribePush = vi.fn();
vi.mock("@/app/r/[tenant]/queue/actions", () => ({
  leaveQueue: (...a: unknown[]) => leaveQueue(...a),
  subscribePush: (...a: unknown[]) => subscribePush(...a),
}));
const useQueueLive = vi.fn();
let polled: LiveSnapshot | null = null;
let terminal: "not_found" | null = null;
let pollError = false;
const refresh = vi.fn();
vi.mock("@/lib/queue/poll", () => ({
  useQueueLive: (opts: { initialData: LiveSnapshot }) => {
    useQueueLive(opts);
    return { data: polled ?? opts.initialData, error: pollError, terminal, refresh };
  },
}));
const subscribeBrowser = vi.fn();
vi.mock("@/lib/queue/push-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/queue/push-client")>()),
  subscribeBrowser: (...a: unknown[]) => subscribeBrowser(...a),
}));

import { LiveEntry, type LiveEntryProps } from "./LiveEntry";

const props = (over: Partial<LiveEntryProps> = {}): LiveEntryProps => ({
  slug: "bistro",
  token: TOKEN,
  initial: liveSnapshot(),
  timeZone: "Europe/Bucharest",
  menuHref: "/r/bistro/menu",
  homeHref: "/r/bistro",
  publicKey: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  polled = null;
  terminal = null;
  pollError = false;
  clearPushSupport();
});
afterEach(() => clearPushSupport());

describe("LiveEntry polling (spec 014 AC 10)", () => {
  it("updates in place: a new snapshot never shows a skeleton or a busy region", () => {
    const { container, rerender } = render(<LiveEntry {...props()} />);
    const main = container.querySelector("main");
    polled = liveSnapshot({ queue_position: 1 });
    rerender(<LiveEntry {...props()} />);
    expect(container.querySelector("main")).toBe(main); // the same element: nothing remounted
    expect(container.querySelector('[aria-busy="true"], [data-testid="skeleton"]')).toBeNull();
    expect(screen.getByTestId("position").textContent).toBe("1");
  });
});

describe("LiveEntry of a deactivated restaurant (spec 009 amendment 3, AC 11)", () => {
  const closed = (phone: string | null = "+40 21 555 0100") =>
    props({
      closed: true,
      initial: liveSnapshot({ restaurant_phone: phone }, null),
    });

  it("shows the notice with the phone, no ETA, no notify control and no menu link", async () => {
    setPushSupport("full");
    // control: the same props on an active restaurant do show the notify button
    const active = render(<LiveEntry {...props({ publicKey: "KEY" })} />);
    expect(await screen.findByRole("button", { name: "Notify me when it's my turn" })).toBeTruthy();
    active.unmount();
    render(<LiveEntry {...{ ...closed(), publicKey: "KEY" }} />);
    await act(async () => {});
    expect(screen.getByTestId("closed-notice").textContent).toContain(
      "The restaurant is temporarily closed online. Contact it directly: +40 21 555 0100.",
    );
    expect(screen.queryByTestId("live-estimate")).toBeNull();
    expect(screen.queryByRole("link", { name: "See the menu" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Notify me when it's my turn" })).toBeNull();
    expect(screen.getByTestId("position").textContent).toBe("3");
  });

  it("ends at 'directly.' without a phone", () => {
    render(<LiveEntry {...closed(null)} />);
    expect(screen.getByTestId("closed-notice").textContent).toContain("Contact it directly.");
  });

  it("keeps leaving the queue", () => {
    render(<LiveEntry {...closed()} />);
    expect(screen.getByRole("button", { name: /leave/i })).toBeTruthy();
  });

  it("asks the poller for no estimate, and an active restaurant for one", () => {
    render(<LiveEntry {...closed()} />);
    expect(useQueueLive).toHaveBeenLastCalledWith(expect.objectContaining({ estimate: false }));
    render(<LiveEntry {...props()} />);
    expect(useQueueLive).toHaveBeenLastCalledWith(expect.objectContaining({ estimate: true }));
    expect(screen.getAllByTestId("closed-notice")).toHaveLength(1);
  });
});

describe("LiveEntry waiting", () => {
  it("shows position, groups ahead, estimate, party, joined time and status", () => {
    render(<LiveEntry {...props()} />);
    expect(screen.getByTestId("position").textContent).toBe("3");
    expect(screen.getByText("2 groups ahead of you")).toBeTruthy();
    expect(screen.getByTestId("live-estimate").textContent).toBe("~10 min");
    expect(screen.getByText("4 guests")).toBeTruthy();
    expect(screen.getByText("19:30")).toBeTruthy();
    expect(screen.getByText("Waiting")).toBeTruthy();
    expect(screen.getByRole("link", { name: "See the menu" }).getAttribute("href")).toBe(
      "/r/bistro/menu",
    );
  });

  it("says ask the staff without an estimate, and You are next at the front", () => {
    render(
      <LiveEntry
        {...props({ initial: liveSnapshot({ groups_ahead: 0, queue_position: 1 }, null) })}
      />,
    );
    expect(screen.getByTestId("live-estimate").textContent).toBe("Ask the staff");
    expect(screen.getByText("You are next")).toBeTruthy();
  });

  it("omits the menu link when the restaurant has no menu", () => {
    render(<LiveEntry {...props({ menuHref: null })} />);
    expect(screen.queryByRole("link", { name: "See the menu" })).toBeNull();
  });

  it("says the page can't refresh and offers a retry", () => {
    pollError = true;
    render(<LiveEntry {...props()} />);
    expect(screen.getByText(/Can't refresh right now/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refresh).toHaveBeenCalled();
  });
});

describe("LiveEntry called", () => {
  const called = () =>
    liveSnapshot(
      { status: "called", queue_position: null, groups_ahead: null, table_label: "12" },
      null,
    );

  it("shows a prominent text and icon cue with the table, announced to assistive tech", () => {
    render(<LiveEntry {...props({ initial: called() })} />);
    const card = screen.getByTestId("called-card");
    expect(card.getAttribute("aria-live")).toBe("assertive");
    expect(card.querySelector("svg")).not.toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your table is ready");
    expect(card.textContent).toContain("Table 12");
    expect(screen.queryByTestId("position")).toBeNull();
  });

  it("asks to come to the entrance when called without a table", () => {
    render(
      <LiveEntry
        {...props({
          initial: liveSnapshot(
            { status: "called", queue_position: null, table_label: null },
            null,
          ),
        })}
      />,
    );
    expect(screen.getAllByText("Please come to the entrance").length).toBeGreaterThan(0);
  });

  it("moves focus to the headline when the table becomes ready", () => {
    const { rerender } = render(<LiveEntry {...props()} />);
    expect(document.activeElement).toBe(document.body);
    polled = called();
    rerender(<LiveEntry {...props()} />);
    expect(document.activeElement?.textContent).toBe("Your table is ready");
  });

  it("can still leave", () => {
    render(<LiveEntry {...props({ initial: called() })} />);
    expect(screen.getByRole("button", { name: "Leave the queue" })).toBeTruthy();
  });
});

describe("LiveEntry final states", () => {
  it.each([
    ["seated", /You have been seated/],
    ["no_show", /given to the next group/],
    ["left", /You left the queue/],
    ["removed", /removed from the queue/],
    ["expired", /The queue has closed/],
  ] as const)("%s", (status, text) => {
    render(
      <LiveEntry
        {...props({
          initial: liveSnapshot({ status, queue_position: null, groups_ahead: null }, null),
        })}
      />,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(text);
    expect(screen.queryByRole("button", { name: "Leave the queue" })).toBeNull();
    expect(screen.queryByTestId("position")).toBeNull();
  });

  it("an erased entry says it has ended, with the restaurant's name and no details (spec 007 AC 5)", async () => {
    storeEntry("bistro", { token: TOKEN, push: true });
    render(
      <LiveEntry
        {...props({
          initial: liveSnapshot(
            { status: "ended", queue_position: null, groups_ahead: null, name: null },
            null,
          ),
        })}
      />,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "This place in the queue has ended.",
    );
    expect(screen.getByTestId("ended-restaurant").textContent).toBe("Bistro");
    expect(screen.queryByText("Party")).toBeNull();
    expect(screen.queryByText("Joined at")).toBeNull();
    expect(screen.queryByRole("button", { name: "Leave the queue" })).toBeNull();
    expect(screen.queryByTestId("position")).toBeNull();
    await waitFor(() => expect(readStoredEntry("bistro")).toBeNull());
  });

  it("forgets the stored entry", async () => {
    storeEntry("bistro", { token: TOKEN, push: false });
    render(
      <LiveEntry
        {...props({ initial: liveSnapshot({ status: "left", queue_position: null }, null) })}
      />,
    );
    await waitFor(() => expect(readStoredEntry("bistro")).toBeNull());
  });

  it("says the link is gone when the server no longer knows it", async () => {
    storeEntry("bistro", { token: TOKEN, push: false });
    terminal = "not_found";
    render(<LiveEntry {...props()} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "This link is no longer valid",
    );
    await waitFor(() => expect(readStoredEntry("bistro")).toBeNull());
  });
});

describe("LiveEntry manifest (spec 007 AC 27)", () => {
  it("links the guest manifest and the Home Screen icon, which React hoists to the head", () => {
    render(
      <LiveEntry {...props({ manifestHref: `/r/bistro/queue/${TOKEN}/manifest.webmanifest` })} />,
    );
    expect(document.head.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe(
      `/r/bistro/queue/${TOKEN}/manifest.webmanifest`,
    );
    expect(document.head.querySelector('link[rel="apple-touch-icon"]')).not.toBeNull();
  });

  it("links nothing without one", () => {
    render(<LiveEntry {...props()} />);
    expect(document.querySelector('link[rel="manifest"]')).toBeNull();
  });
});

describe("LiveEntry leave", () => {
  const open = () => fireEvent.click(screen.getByRole("button", { name: "Leave the queue" }));

  it("asks first, and Stay changes nothing", async () => {
    render(<LiveEntry {...props()} />);
    open();
    expect(screen.getByText("Leave the queue? You will lose your place.")).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Stay");
    fireEvent.click(screen.getByRole("button", { name: "Stay" }));
    expect(leaveQueue).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Leave the queue" })).toBeTruthy();
  });

  it("leaves after the confirm and refreshes the page state", async () => {
    leaveQueue.mockResolvedValue({ ok: true, data: { status: "left" } });
    render(<LiveEntry {...props()} />);
    open();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Yes, leave" })));
    expect(leaveQueue).toHaveBeenCalledWith("bistro", { token: TOKEN });
    expect(refresh).toHaveBeenCalled();
  });

  it("shows the server's refusal", async () => {
    leaveQueue.mockResolvedValue({ ok: false, error: queueError("invalid_transition") });
    render(<LiveEntry {...props()} />);
    open();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Yes, leave" })));
    expect((await screen.findByRole("alert")).textContent).toMatch(/can no longer be changed/);
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("LiveEntry notify me", () => {
  const notify = () => screen.queryByRole("button", { name: "Notify me when it's my turn" });
  const keepOpen = "Keep this page open, we'll show it here";

  it.each([
    ["keys off", "full", null, false],
    ["no PushManager", "no-push-manager", "KEY", false],
    ["no service worker", "no-service-worker", "KEY", false],
    ["supported", "full", "KEY", true],
  ] as const)("%s", async (_n, support, key, visible) => {
    setPushSupport(support);
    render(<LiveEntry {...props({ publicKey: key })} />);
    await waitFor(() => expect(!!notify()).toBe(visible));
    expect(screen.getAllByText(keepOpen).length).toBe(1); // always said: the page is the fallback
  });

  describe("on an iPhone (spec 007 AC 27)", () => {
    const hint =
      "To get a notification on iPhone, tap Share, then Add to Home Screen, and open this page from there.";
    const IPHONE =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1";
    const realUserAgent = navigator.userAgent;
    const setUserAgent = (value: string) =>
      Object.defineProperty(navigator, "userAgent", { value, configurable: true });
    afterEach(() => {
      setUserAgent(realUserAgent);
      delete (navigator as unknown as Record<string, unknown>).standalone;
    });

    it("replaces the button with how to install, while the page is not standalone", async () => {
      setPushSupport("no-push-manager"); // what Safari reports outside an installed app
      setUserAgent(IPHONE);
      render(<LiveEntry {...props({ publicKey: "KEY" })} />);
      expect((await screen.findByTestId("iphone-install-hint")).textContent).toBe(hint);
      expect(notify()).toBeNull();
    });

    it("shows the push control when opened from the Home Screen", async () => {
      setPushSupport("full");
      setUserAgent(IPHONE);
      Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
      render(<LiveEntry {...props({ publicKey: "KEY" })} />);
      await waitFor(() => expect(notify()).not.toBeNull());
      expect(screen.queryByTestId("iphone-install-hint")).toBeNull();
    });

    it("says nothing about installing where the server has no push keys", async () => {
      setPushSupport("no-push-manager");
      setUserAgent(IPHONE);
      render(<LiveEntry {...props({ publicKey: null })} />);
      expect(screen.queryByTestId("iphone-install-hint")).toBeNull();
      expect(screen.getAllByText(keepOpen).length).toBe(1);
    });
  });

  it("subscribes on tap and says so", async () => {
    setPushSupport("full");
    subscribeBrowser.mockResolvedValue({
      endpoint: "https://fcm.googleapis.com/x",
      p256dh: "p",
      auth: "a",
    });
    subscribePush.mockResolvedValue({ ok: true, data: { subscribed: true } });
    render(<LiveEntry {...props({ publicKey: "KEY" })} />);
    await act(
      async () =>
        void fireEvent.click(
          await screen.findByRole("button", { name: "Notify me when it's my turn" }),
        ),
    );
    expect(subscribeBrowser).toHaveBeenCalledWith("KEY");
    expect(subscribePush).toHaveBeenCalledWith("bistro", expect.objectContaining({ token: TOKEN }));
    expect(await screen.findByText("We'll notify you when it's your turn")).toBeTruthy();
    expect(readStoredEntry("bistro")).toEqual({ token: TOKEN, push: true });
  });

  it("falls back to the page when the browser blocks it", async () => {
    setPushSupport("full");
    (
      window as unknown as { Notification: { requestPermission: () => Promise<string> } }
    ).Notification.requestPermission = async () => "denied";
    render(<LiveEntry {...props({ publicKey: "KEY" })} />);
    await act(
      async () =>
        void fireEvent.click(
          await screen.findByRole("button", { name: "Notify me when it's my turn" }),
        ),
    );
    expect(await screen.findByText(/blocked in this browser/)).toBeTruthy();
    expect(subscribePush).not.toHaveBeenCalled();
  });

  it("shows it as on when the guest turned it on while joining", async () => {
    setPushSupport("full");
    storeEntry("bistro", { token: TOKEN, push: true });
    render(<LiveEntry {...props({ publicKey: "KEY" })} />);
    expect(await screen.findByText("We'll notify you when it's your turn")).toBeTruthy();
    expect(notify()).toBeNull();
  });
});

describe("LiveEntry notify me after hydration", () => {
  it("turns to On when the stored subscription is read after the first render", async () => {
    setPushSupport("full");
    const { rerender } = render(<LiveEntry {...props({ publicKey: "KEY" })} />);
    storeEntry("bistro", { token: TOKEN, push: true });
    rerender(<LiveEntry {...props({ publicKey: "KEY" })} />);
    expect(await screen.findByText("We'll notify you when it's your turn")).toBeTruthy();
  });
});
