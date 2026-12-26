// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GuestRequestLive, GuestRequestStatusRow } from "@repo/shared";

const createGuestRequest = vi.fn();
const cancelGuestRequest = vi.fn();
vi.mock("@/app/r/[tenant]/t/actions", () => ({
  createGuestRequest: (...a: unknown[]) => createGuestRequest(...a),
  cancelGuestRequest: (...a: unknown[]) => cancelGuestRequest(...a),
}));
let polled: GuestRequestStatusRow | null = null;
let terminal: "not_found" | null = null;
let pollError = false;
const refresh = vi.fn();
vi.mock("@/lib/guest-request/poll", () => ({
  useGuestRequestStatus: (opts: { initialData: GuestRequestStatusRow }) => ({
    data: polled ?? opts.initialData,
    error: pollError,
    terminal,
    refresh,
  }),
}));

import { GuestRequestPage, type GuestRequestPageProps } from "./GuestRequestPage";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
let n = 0;
const live = (over: Partial<GuestRequestLive>): GuestRequestLive => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  kind: "call",
  status: "open",
  extras: [],
  payment: null,
  separate: null,
  created_at: new Date().toISOString(),
  done_at: null,
  ...over,
});
const status = (over: Partial<GuestRequestStatusRow> = {}): GuestRequestStatusRow => ({
  table_label: "7",
  restaurant_name: "Bistro",
  feature_enabled: true,
  accepting: true,
  requests: [],
  ...over,
});
const props = (over: Partial<GuestRequestPageProps> = {}): GuestRequestPageProps => ({
  slug: "bistro",
  token: TOKEN,
  initial: status(),
  timeZone: "Europe/Bucharest",
  menuHref: "/r/bistro/menu",
  homeHref: "/r/bistro",
  mineIds: [],
  ...over,
});
const region = (name: string) => within(screen.getByRole("region", { name }));

beforeEach(() => {
  vi.clearAllMocks();
  polled = null;
  terminal = null;
  pollError = false;
  createGuestRequest.mockResolvedValue({
    ok: true,
    data: { request_id: "x", kind: "call", status: "open", mine: true },
  });
  cancelGuestRequest.mockResolvedValue({ ok: true, data: { status: "cancelled" } });
});
afterEach(cleanup);

describe("GuestRequestPage (spec 008 AC 6, 9)", () => {
  it("shows the table, the three blocks and the menu link; no staff name, no free text field", () => {
    render(<GuestRequestPage {...props()} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Table 7");
    region("Call the waiter").getByRole("button", { name: "Call the waiter" });
    region("Ask for the bill").getByRole("button", { name: "Ask for the bill" });
    region("We also need").getByRole("button", { name: "Send" });
    expect(screen.getByRole("link", { name: "See the menu" }).getAttribute("href")).toBe(
      "/r/bistro/menu",
    );
    expect(document.querySelector("textarea, input[type=text]")).toBeNull();
    expect(screen.queryByText(/Something else/i)).toBeNull();
  });

  it("preselects Card and sends the choice with the separate switch", async () => {
    render(<GuestRequestPage {...props()} />);
    expect((screen.getByRole("radio", { name: "Card" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Cash" }));
    fireEvent.click(screen.getByRole("switch", { name: /We pay separately/ }));
    fireEvent.click(screen.getByRole("button", { name: "Ask for the bill" }));
    await waitFor(() => expect(createGuestRequest).toHaveBeenCalled());
    expect(createGuestRequest).toHaveBeenCalledWith("bistro", {
      token: TOKEN,
      kind: "bill",
      payment: "cash",
      separate: true,
    });
  });

  it("sends the chosen extras as one request, in the fixed list's terms", async () => {
    render(<GuestRequestPage {...props()} />);
    const send = screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Napkins" }));
    fireEvent.click(screen.getByRole("button", { name: "High chair" }));
    expect(screen.getByRole("button", { name: "Napkins" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(send);
    await waitFor(() => expect(createGuestRequest).toHaveBeenCalled());
    expect(createGuestRequest).toHaveBeenCalledWith("bistro", {
      token: TOKEN,
      kind: "extras",
      extras: ["napkins", "high_chair"],
    });
  });

  it("sent, not taken: the text, and Cancel only on the device that holds the proof", () => {
    const mine = live({ kind: "call" });
    const { unmount } = render(
      <GuestRequestPage
        {...props({ initial: status({ requests: [mine] }), mineIds: [mine.id] })}
      />,
    );
    region("Call the waiter").getByText("Sent. A waiter will come.");
    expect(region("Call the waiter").getByRole("button", { name: /Cancel/ })).toBeTruthy();
    unmount();
    render(<GuestRequestPage {...props({ initial: status({ requests: [mine] }) })} />);
    region("Call the waiter").getByText("Sent. A waiter will come.");
    expect(screen.queryByRole("button", { name: /Cancel/ })).toBeNull();
  });

  it("cancel calls the action with the code and the kind only, then polls", async () => {
    const mine = live({ kind: "call" });
    render(
      <GuestRequestPage
        {...props({ initial: status({ requests: [mine] }), mineIds: [mine.id] })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Cancel/ }));
    await waitFor(() => expect(cancelGuestRequest).toHaveBeenCalled());
    expect(cancelGuestRequest).toHaveBeenCalledWith("bistro", { token: TOKEN, kind: "call" });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("taken by a waiter: 'A waiter is coming', never a name, no cancel", () => {
    const taken = live({ kind: "call", status: "taken" });
    render(
      <GuestRequestPage
        {...props({ initial: status({ requests: [taken] }), mineIds: [taken.id] })}
      />,
    );
    region("Call the waiter").getByText("A waiter is coming.");
    expect(screen.queryByRole("button", { name: /Cancel/ })).toBeNull();
  });

  it.each([
    ["card", false, "Sent. Paying by card."],
    ["cash", true, "Sent. Paying by cash, separately."],
  ] as const)("a sent bill request by %s (separate %s)", (payment, separate, text) => {
    const bill = live({ kind: "bill", payment, separate });
    render(<GuestRequestPage {...props({ initial: status({ requests: [bill] }) })} />);
    region("Ask for the bill").getByText(text);
  });

  it("a taken bill request says what comes: the card terminal or the bill", () => {
    const card = live({ kind: "bill", status: "taken", payment: "card", separate: false });
    const { unmount } = render(
      <GuestRequestPage {...props({ initial: status({ requests: [card] }) })} />,
    );
    region("Ask for the bill").getByText("A waiter is coming with the card terminal.");
    unmount();
    const cash = live({ kind: "bill", status: "taken", payment: "cash", separate: false });
    render(<GuestRequestPage {...props({ initial: status({ requests: [cash] }) })} />);
    region("Ask for the bill").getByText("A waiter is coming with the bill.");
  });

  it("extras: 'Sent: Water, Napkins', and once taken 'A waiter is bringing it' while new ones can be chosen", () => {
    const open = live({ kind: "extras", extras: ["napkins", "water"] });
    const { unmount } = render(
      <GuestRequestPage {...props({ initial: status({ requests: [open] }) })} />,
    );
    region("We also need").getByText("Sent: Water, Napkins");
    unmount();
    const taken = live({ kind: "extras", status: "taken", extras: ["water"] });
    render(<GuestRequestPage {...props({ initial: status({ requests: [taken] }) })} />);
    region("We also need").getByText(/A waiter is bringing it\./);
    region("We also need").getByRole("button", { name: "Cutlery" });
  });

  it("done: back to the first state, with 'Done at 20:41' for ten minutes", () => {
    const at = new Date(Date.now() - 2 * 60_000).toISOString();
    const done = live({ kind: "call", status: "done", done_at: at });
    render(<GuestRequestPage {...props({ initial: status({ requests: [done] }) })} />);
    region("Call the waiter").getByRole("button", { name: "Call the waiter" });
    region("Call the waiter").getByText(/^Done at \d\d:\d\d$/);
  });

  it("closed: the blocks are disabled with 'We're closed now' and the menu link stays", () => {
    render(<GuestRequestPage {...props({ initial: status({ accepting: false }) })} />);
    expect(screen.getByTestId("closed-notice").textContent).toContain("We're closed now");
    for (const name of ["Call the waiter", "Ask for the bill"]) {
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    expect(screen.getByRole("link", { name: "See the menu" })).toBeTruthy();
  });

  it("without the plan feature: 'Ask a member of staff', no request blocks, the menu link stays", () => {
    render(
      <GuestRequestPage
        {...props({ initial: status({ feature_enabled: false, accepting: false }) })}
      />,
    );
    expect(screen.getByTestId("ask-staff").textContent).toContain("Ask a member of staff");
    expect(screen.queryByRole("button", { name: "Call the waiter" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Ask for the bill" })).toBeNull();
    expect(screen.getByRole("link", { name: "See the menu" })).toBeTruthy();
  });

  it("a replaced code (a final poll answer) shows 'This code no longer works' with a way back", () => {
    terminal = "not_found";
    render(<GuestRequestPage {...props()} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("This code no longer works");
    expect(screen.getByRole("link", { name: /restaurant's page/ }).getAttribute("href")).toBe(
      "/r/bistro",
    );
  });

  it("shows the action's own message when it is refused, and keeps the block usable", async () => {
    createGuestRequest.mockResolvedValue({
      ok: false,
      error: {
        code: "RATE_LIMITED",
        message: "Too many requests from this network. Please ask a member of staff.",
      },
    });
    render(<GuestRequestPage {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "Call the waiter" }));
    await waitFor(() => expect(screen.getByTestId("request-error")).toBeTruthy());
    expect(screen.getByTestId("request-error").textContent).toContain(
      "Too many requests from this network",
    );
    expect(
      (screen.getByRole("button", { name: "Call the waiter" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("offers a retry when a poll failed, and keeps the last state", () => {
    pollError = true;
    render(<GuestRequestPage {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refresh).toHaveBeenCalled();
  });
});
