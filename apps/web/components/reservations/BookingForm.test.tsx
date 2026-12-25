// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AvailabilitySlot } from "@repo/shared";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
  usePathname: () => "/r/bistro/book",
}));
const getAvailabilityAction = vi.fn();
const createGuestBooking = vi.fn();
vi.mock("@/app/r/[tenant]/book/actions", () => ({
  getAvailabilityAction: (...a: unknown[]) => getAvailabilityAction(...a),
  createGuestBooking: (...a: unknown[]) => createGuestBooking(...a),
}));

import { BookingForm, type BookingFormProps } from "./BookingForm";
const userEvent = {
  click: async (el: Element) => {
    await act(async () => {
      fireEvent.click(el);
    });
  },
  type: async (el: Element, text: string) => {
    await act(async () => {
      fireEvent.change(el, { target: { value: text } });
    });
  },
};

import { bookingDays } from "@/lib/domain/reservations/booking-ui";

const slot = (time: string, over: Partial<AvailabilitySlot> = {}): AvailabilitySlot => ({
  starts_at: `2026-12-27T${time}:00.000Z`,
  local_time: time,
  available: true,
  reason: null,
  ...over,
});

const props = (over: Partial<BookingFormProps> = {}): BookingFormProps => ({
  slug: "bistro",
  config: {
    accepting: true,
    max_party: 8,
    biggest_table: 6,
    horizon_days: 14,
    duration: 120,
    country: "RO",
  },
  days: bookingDays(Date.parse("2026-12-27T08:00:00Z"), "Europe/Bucharest", 14),
  phone: "+40 21 555 0101",
  demo: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  getAvailabilityAction.mockResolvedValue({
    ok: true,
    data: [
      slot("10:00", { available: false, reason: "past" }),
      slot("10:30", { available: false, reason: "too_soon" }),
      slot("12:00", { available: false, reason: "full" }),
      slot("18:00"),
      slot("18:15"),
    ],
  });
});

const field = (id: string) => document.getElementById(id) as HTMLInputElement;

async function ready() {
  await screen.findByText("2 times available");
}

describe("BookingForm loading", () => {
  it("shows the time grid placeholder and the status line while the times load, then the real times", async () => {
    render(<BookingForm {...props()} />);
    expect(screen.getByTestId("time-grid-skeleton")).toBeTruthy();
    expect(screen.getByText("Loading times")).toBeTruthy();
    await ready();
    expect(screen.queryByTestId("time-grid-skeleton")).toBeNull();
  });
});

describe("BookingForm times", () => {
  it("shows every unavailable time disabled with its text reason", async () => {
    render(<BookingForm {...props()} />);
    await ready();
    for (const [time, reason] of [
      ["10:00", "Past"],
      ["10:30", "Too soon"],
      ["12:00", "Full"],
    ]) {
      const b = screen.getByRole("button", { name: new RegExp(`${time}\\s*${reason}`) });
      expect(b).toHaveProperty("disabled", true);
    }
    expect(screen.getByRole("button", { name: "18:00" })).toHaveProperty("disabled", false);
  });

  it("shows Closed for a closed day and no grid", async () => {
    getAvailabilityAction.mockResolvedValue({ ok: true, data: [] });
    render(<BookingForm {...props()} />);
    expect((await screen.findAllByText("Closed")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("offers a retry when the times fail to load", async () => {
    getAvailabilityAction.mockResolvedValueOnce({
      ok: false,
      error: { code: "internal", message: "Something went wrong." },
    });
    render(<BookingForm {...props()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await ready();
  });

  it("asks for the day and party of the pick", async () => {
    render(<BookingForm {...props()} />);
    await ready();
    expect(getAvailabilityAction).toHaveBeenCalledWith("bistro", { day: "2026-12-27", party: 2 });
    await userEvent.click(screen.getByRole("button", { name: "More guests" }));
    await waitFor(() =>
      expect(getAvailabilityAction).toHaveBeenLastCalledWith("bistro", {
        day: "2026-12-27",
        party: 3,
      }),
    );
  });
});

describe("BookingForm party", () => {
  it("above the biggest table says to call and hides the form", async () => {
    render(<BookingForm {...props({ config: { ...props().config, biggest_table: 2 } })} />);
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "More guests" }));
    expect(screen.getByText("For more than 2 guests, please call")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Call \+40 21 555 0101/ })).toHaveProperty(
      "href",
      "tel:+40215550101",
    );
    expect(screen.queryByRole("button", { name: /^Book/ })).toBeNull();
  });

  it("stops the stepper at max_party", async () => {
    render(<BookingForm {...props({ config: { ...props().config, max_party: 2 } })} />);
    await ready();
    expect(screen.getByRole("button", { name: "More guests" })).toHaveProperty("disabled", true);
  });
});

describe("BookingForm demo", () => {
  it("shows the notice and prefills the fictional guest", async () => {
    render(
      <BookingForm
        {...props({
          demo: { name: "Ana Demo", phone: "+40 712345678", email: "guest-1@example.com" },
        })}
      />,
    );
    await ready();
    expect(screen.getByTestId("demo-notice").textContent).toBe(
      "Demo: nothing is sent, don't enter real details",
    );
    expect(field("book-name")).toHaveProperty("value", "Ana Demo");
    expect(field("book-phone")).toHaveProperty("value", "+40 712345678");
    expect(field("book-email")).toHaveProperty("value", "guest-1@example.com");
  });
  it("has no notice and an empty form on a normal tenant", async () => {
    render(<BookingForm {...props()} />);
    await ready();
    expect(screen.queryByTestId("demo-notice")).toBeNull();
    expect(field("book-name")).toHaveProperty("value", "");
  });
});

async function fillAndPick() {
  await ready();
  await userEvent.type(field("book-name"), "Ana");
  await userEvent.type(field("book-phone"), "0722 123 456");
  await userEvent.type(field("book-email"), "ana@example.com");
  await userEvent.click(screen.getByRole("button", { name: "18:00" }));
}

describe("BookingForm submit", () => {
  it("validates next to the fields and focuses the first one", async () => {
    render(<BookingForm {...props()} />);
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Book" }));
    expect(screen.getByText("Pick a time first.")).toBeTruthy();
    expect(screen.getByText("Enter your name (up to 60 characters).")).toBeTruthy();
    expect(createGuestBooking).not.toHaveBeenCalled();
    expect(document.activeElement?.id).toBe("book-time-heading");
  });

  it("books, sends the honeypot, and goes to the private link", async () => {
    createGuestBooking.mockResolvedValue({
      ok: true,
      data: { token: "a".repeat(32), status: "booked", starts_at: "x" },
    });
    render(<BookingForm {...props()} />);
    await fillAndPick();
    await userEvent.click(screen.getByRole("button", { name: /^Book for/ }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/r/bistro/book/${"a".repeat(32)}`));
    expect(createGuestBooking).toHaveBeenCalledWith(
      "bistro",
      expect.objectContaining({ party: 2, channel: "email", hm_extra_info: "" }),
    );
  });

  it("disables the button while pending so a second click does nothing", async () => {
    let resolve!: (v: unknown) => void;
    createGuestBooking.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<BookingForm {...props()} />);
    await fillAndPick();
    const button = screen.getByRole("button", { name: /^Book for/ });
    await userEvent.click(button);
    const busy = await screen.findByRole("button", { name: "Booking…" });
    expect(busy).toHaveProperty("disabled", true);
    fireEvent.submit(busy.closest("form")!);
    expect(createGuestBooking).toHaveBeenCalledTimes(1);
    resolve({
      ok: false,
      error: { code: "internal", message: "Something went wrong. Try again." },
    });
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("Something went wrong"),
    );
    // The alert is set before the transition ends, so wait for the button to come back.
    expect(await screen.findByRole("button", { name: /^Book for/ })).toHaveProperty(
      "disabled",
      false,
    );
  });

  it("slot_taken: says so, clears the pick and reloads the times", async () => {
    createGuestBooking.mockResolvedValue({
      ok: false,
      error: { code: "slot_taken", message: "That time was just taken. Pick another time." },
    });
    render(<BookingForm {...props()} />);
    await fillAndPick();
    const calls = getAvailabilityAction.mock.calls.length;
    await userEvent.click(screen.getByRole("button", { name: /^Book for/ }));
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("That time was just taken"),
    );
    await waitFor(() => expect(getAvailabilityAction.mock.calls.length).toBe(calls + 1));
    expect(screen.getByRole("button", { name: "Book" })).toBeTruthy();
  });

  it("limit_reached shows the server message", async () => {
    createGuestBooking.mockResolvedValue({
      ok: false,
      error: { code: "limit_reached", message: "Too many bookings for this phone or email." },
    });
    render(<BookingForm {...props()} />);
    await fillAndPick();
    await userEvent.click(screen.getByRole("button", { name: /^Book for/ }));
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("Too many bookings"),
    );
  });

  it("an invalid phone from the server lands on the phone field", async () => {
    createGuestBooking.mockResolvedValue({
      ok: false,
      error: { code: "invalid_input", message: "x", detail: "phone" },
    });
    render(<BookingForm {...props()} />);
    await fillAndPick();
    await userEvent.click(screen.getByRole("button", { name: /^Book for/ }));
    expect(await screen.findByText(/valid phone number/)).toBeTruthy();
    expect(document.activeElement?.id).toBe("book-phone");
  });

  it("hides the email field for the phone channel", async () => {
    render(<BookingForm {...props()} />);
    await ready();
    await userEvent.click(screen.getByLabelText("Phone", { selector: "input[type=radio]" }));
    expect(document.getElementById("book-email")).toBeNull();
  });
});
