// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queueError } from "@/lib/queue/errors";
import { readStoredEntry, storeEntry } from "@/lib/queue/guest-storage";
import { QueuePollError } from "@/lib/queue/poll-fetch";
import { HONEYPOT_FIELD } from "@/lib/reservations/honeypot";
import { TOKEN, clearPushSupport, inputs, live, setPushSupport, statusSnapshot } from "./fixtures";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => "/r/bistro/queue",
}));
const joinQueue = vi.fn();
const subscribePush = vi.fn();
vi.mock("@/app/r/[tenant]/queue/actions", () => ({
  joinQueue: (...a: unknown[]) => joinQueue(...a),
  subscribePush: (...a: unknown[]) => subscribePush(...a),
}));
let polled: ReturnType<typeof statusSnapshot> | null = null;
vi.mock("@/lib/queue/poll", () => ({
  useQueueStatus: ({ initialData }: { initialData: unknown }) => ({
    data: polled ?? initialData,
    error: false,
    terminal: null,
    refresh: () => {},
  }),
}));
const pollLive = vi.fn();
vi.mock("@/lib/queue/poll-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/queue/poll-fetch")>()),
  pollLive: (...a: unknown[]) => pollLive(...a),
}));
vi.mock("@/lib/supabase/anon-browser", () => ({ createAnonBrowserClient: () => ({}) }));
const subscribeBrowser = vi.fn();
vi.mock("@/lib/queue/push-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/queue/push-client")>()),
  subscribeBrowser: (...a: unknown[]) => subscribeBrowser(...a),
}));

import { JoinForm, type JoinFormProps } from "./JoinForm";

const props = (over: Partial<JoinFormProps> = {}): JoinFormProps => ({
  slug: "bistro",
  initial: statusSnapshot(),
  areas: [],
  closesAt: null,
  demoName: null,
  publicKey: null,
  ...over,
});

const type = (el: Element, value: string) =>
  act(async () => void fireEvent.change(el, { target: { value } }));
const submit = async () =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name: "Join the queue" })));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  polled = null;
  clearPushSupport();
});
afterEach(() => clearPushSupport());

describe("JoinForm validation", () => {
  it("refuses an empty name without calling the server and focuses the field", async () => {
    render(<JoinForm {...props()} />);
    await submit();
    expect(joinQueue).not.toHaveBeenCalled();
    expect(await screen.findByText(/Enter your first name/)).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.id).toBe("queue-name"));
  });

  it("refuses a phone with letters", async () => {
    render(<JoinForm {...props()} />);
    await type(screen.getByLabelText("First name", { exact: false }), "Radu");
    await type(screen.getByLabelText("Phone (optional)"), "call me");
    await submit();
    expect(await screen.findByText(/valid phone number/)).toBeTruthy();
    expect(joinQueue).not.toHaveBeenCalled();
  });

  it("limits the party stepper to max_party", async () => {
    render(
      <JoinForm
        {...props({
          initial: statusSnapshot({
            status: { groups: 0, accepting: true, max_party: 3, open_now: true },
          }),
        })}
      />,
    );
    const more = screen.getByRole("button", { name: "More guests" });
    await act(async () => void fireEvent.click(more));
    expect(screen.getByTestId("party-value").textContent).toBe("3");
    expect((more as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("JoinForm join", () => {
  it("sends the values and the honeypot, stores the token and goes to the live page", async () => {
    joinQueue.mockResolvedValue({
      ok: true,
      data: { token: TOKEN, status: "waiting", joined_at: "x" },
    });
    render(<JoinForm {...props()} />);
    await type(screen.getByLabelText("First name", { exact: false }), " Radu ");
    await type(screen.getByLabelText("Phone (optional)"), "+40 712 345 678");
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/r/bistro/queue/${TOKEN}`));
    expect(joinQueue).toHaveBeenCalledWith("bistro", {
      name: "Radu",
      party: 2,
      phone: "+40 712 345 678",
      area_id: null,
      [HONEYPOT_FIELD]: "",
    });
    expect(readStoredEntry("bistro")).toEqual({ token: TOKEN, push: false });
  });

  it("shows the area choice only for more than one area and sends it", async () => {
    joinQueue.mockResolvedValue({
      ok: true,
      data: { token: TOKEN, status: "waiting", joined_at: "x" },
    });
    const areaId = "11111111-1111-4111-8111-111111111111";
    const { unmount } = render(
      <JoinForm {...props({ areas: [{ id: areaId, name: "Terrace" }] })} />,
    );
    expect(screen.queryByLabelText("Where would you like to sit?")).toBeNull();
    unmount();
    render(
      <JoinForm
        {...props({
          areas: [
            { id: areaId, name: "Terrace" },
            { id: "22222222-2222-4222-8222-222222222222", name: "Inside" },
          ],
        })}
      />,
    );
    await type(screen.getByLabelText("First name", { exact: false }), "Radu");
    await type(screen.getByLabelText("Where would you like to sit?"), areaId);
    await submit();
    await waitFor(() => expect(joinQueue).toHaveBeenCalled());
    expect(joinQueue.mock.calls[0]?.[1]).toMatchObject({ area_id: areaId });
  });

  it.each([
    [queueError("queue_closed", "hours"), /restaurant is closed/],
    [queueError("queue_closed", "not_accepting"), /not accepting/],
    [queueError("queue_full"), /The queue is full, please ask at the door/],
    [queueError("limit_reached", "rate"), /last hour/],
  ])("shows the refusal %#", async (error, text) => {
    joinQueue.mockResolvedValue({ ok: false, error });
    render(<JoinForm {...props()} />);
    await type(screen.getByLabelText("First name", { exact: false }), "Radu");
    await submit();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(text);
    expect(push).not.toHaveBeenCalled();
  });

  it("marks the phone field when the phone is already queued", async () => {
    joinQueue.mockResolvedValue({ ok: false, error: queueError("limit_reached", "phone") });
    render(<JoinForm {...props()} />);
    await type(screen.getByLabelText("First name", { exact: false }), "Radu");
    await type(screen.getByLabelText("Phone (optional)"), "+40 712 345 678");
    await submit();
    expect(await screen.findByText("This phone number is already in the queue.")).toBeTruthy();
    expect(screen.getByLabelText("Phone (optional)").getAttribute("aria-invalid")).toBe("true");
  });

  it("maps an invalid field from the server to that field", async () => {
    joinQueue.mockResolvedValue({ ok: false, error: queueError("invalid_input", "name") });
    render(<JoinForm {...props()} />);
    await type(screen.getByLabelText("First name", { exact: false }), "Radu");
    await submit();
    expect(await screen.findByText(/Enter your first name/)).toBeTruthy();
  });
});

describe("JoinForm page states", () => {
  it("shows the demo notice and a fictional first name only on the demo tenant", () => {
    const { unmount } = render(<JoinForm {...props({ demoName: "Alex" })} />);
    expect(screen.getByTestId("demo-notice").textContent).toBe("Demo: nothing is sent");
    expect((screen.getByLabelText("First name", { exact: false }) as HTMLInputElement).value).toBe(
      "Alex",
    );
    unmount();
    render(<JoinForm {...props()} />);
    expect(screen.queryByTestId("demo-notice")).toBeNull();
    expect((screen.getByLabelText("First name", { exact: false }) as HTMLInputElement).value).toBe(
      "",
    );
  });

  it("shows the phone hint", () => {
    render(<JoinForm {...props()} />);
    expect(screen.getByText("Only so staff can call you if you step away")).toBeTruthy();
  });

  it("shows the estimate of the chosen party and the groups ahead", async () => {
    polled = statusSnapshot({
      status: { groups: 1, accepting: true, max_party: 6, open_now: true },
      inputs: inputs({ entries: [{ party: 2, area_id: null, position: 1 }] }),
    });
    render(<JoinForm {...props({ initial: polled })} />);
    expect(screen.getByTestId("join-estimate").textContent).toBe("~1 h 20 min");
    expect(screen.getByText("1 group ahead")).toBeTruthy();
    // a party of 5 fits no table (capacity 4)
    for (let i = 0; i < 3; i++) {
      await act(
        async () => void fireEvent.click(screen.getByRole("button", { name: "More guests" })),
      );
    }
    expect(screen.getByTestId("join-estimate").textContent).toBe("Ask the staff");
  });

  it("warns when the estimate runs past closing, and not otherwise", () => {
    const { unmount } = render(<JoinForm {...props({ closesAt: "2026-12-25T18:10:00.000Z" })} />);
    expect(screen.getByText("You may not be seated before closing")).toBeTruthy();
    unmount();
    render(<JoinForm {...props({ closesAt: "2026-12-25T23:00:00.000Z" })} />);
    expect(screen.queryByText("You may not be seated before closing")).toBeNull();
  });

  it("replaces the form with a notice when closed or not accepting", () => {
    polled = statusSnapshot({
      status: { groups: 0, accepting: true, max_party: 6, open_now: false },
    });
    const { unmount } = render(<JoinForm {...props()} />);
    expect(screen.getByRole("status").textContent).toMatch(/restaurant is closed/);
    expect(screen.queryByRole("button", { name: "Join the queue" })).toBeNull();
    unmount();
    polled = statusSnapshot({
      status: { groups: 0, accepting: false, max_party: 6, open_now: true },
    });
    render(<JoinForm {...props()} />);
    expect(screen.getByRole("status").textContent).toMatch(/not accepting/);
  });
});

describe("JoinForm notify switch", () => {
  it.each([
    ["keys off", "full", null, false],
    ["no PushManager", "no-push-manager", "KEY", false],
    ["no service worker", "no-service-worker", "KEY", false],
    ["supported", "full", "KEY", true],
  ] as const)("%s", async (_name, support, key, visible) => {
    setPushSupport(support);
    render(<JoinForm {...props({ publicKey: key })} />);
    await waitFor(() =>
      expect(!!screen.queryByRole("switch", { name: "Notify me when it's my turn" })).toBe(visible),
    );
  });

  it("subscribes after joining when the guest turned it on", async () => {
    setPushSupport("full");
    subscribeBrowser.mockResolvedValue({
      endpoint: "https://fcm.googleapis.com/x",
      p256dh: "p",
      auth: "a",
    });
    subscribePush.mockResolvedValue({ ok: true, data: { subscribed: true } });
    joinQueue.mockResolvedValue({
      ok: true,
      data: { token: TOKEN, status: "waiting", joined_at: "x" },
    });
    render(<JoinForm {...props({ publicKey: "KEY" })} />);
    const toggle = await screen.findByRole("switch", { name: "Notify me when it's my turn" });
    await act(async () => void fireEvent.click(toggle));
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await type(screen.getByLabelText("First name", { exact: false }), "Radu");
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(subscribePush).toHaveBeenCalledWith("bistro", {
      token: TOKEN,
      endpoint: "https://fcm.googleapis.com/x",
      p256dh: "p",
      auth: "a",
    });
    expect(readStoredEntry("bistro")).toEqual({ token: TOKEN, push: true });
  });

  it("stays off and says so when the browser blocks notifications", async () => {
    setPushSupport("full");
    (
      window as unknown as { Notification: { requestPermission: () => Promise<string> } }
    ).Notification.requestPermission = async () => "denied";
    render(<JoinForm {...props({ publicKey: "KEY" })} />);
    const toggle = await screen.findByRole("switch");
    await act(async () => void fireEvent.click(toggle));
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("Notifications are blocked in this browser")).toBeTruthy();
  });
});

describe("JoinForm stored entry", () => {
  it("goes to the live page of an active stored entry", async () => {
    storeEntry("bistro", { token: TOKEN, push: false });
    pollLive.mockResolvedValue({
      live: live({ status: "called" }),
      estimate: null,
      serverNow: null,
    });
    render(<JoinForm {...props()} />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/r/bistro/queue/${TOKEN}`));
    expect(pollLive).toHaveBeenCalledWith(expect.anything(), "bistro", TOKEN);
  });

  it.each(["seated", "no_show", "left", "removed", "expired"] as const)(
    "clears a stored entry that is %s and keeps the form",
    async (status) => {
      storeEntry("bistro", { token: TOKEN, push: false });
      pollLive.mockResolvedValue({ live: live({ status }), estimate: null, serverNow: null });
      render(<JoinForm {...props()} />);
      await waitFor(() => expect(readStoredEntry("bistro")).toBeNull());
      expect(replace).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Join the queue" })).toBeTruthy();
    },
  );

  it("clears the key when the link is unknown", async () => {
    storeEntry("bistro", { token: TOKEN, push: false });
    pollLive.mockRejectedValue(new QueuePollError(queueError("not_found")));
    render(<JoinForm {...props()} />);
    await waitFor(() => expect(readStoredEntry("bistro")).toBeNull());
  });

  it("keeps the key on a network error", async () => {
    storeEntry("bistro", { token: TOKEN, push: false });
    pollLive.mockRejectedValue(new QueuePollError(queueError("internal")));
    render(<JoinForm {...props()} />);
    await waitFor(() =>
      expect(screen.queryByText("Looking for your place in the queue")).toBeNull(),
    );
    expect(readStoredEntry("bistro")).not.toBeNull();
    expect(replace).not.toHaveBeenCalled();
  });

  it("does not ask the server when nothing is stored", () => {
    render(<JoinForm {...props()} />);
    expect(pollLive).not.toHaveBeenCalled();
  });
});
