// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReservationLookup } from "@repo/shared";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
const cancelGuestBooking = vi.fn();
vi.mock("@/app/r/[tenant]/book/actions", () => ({
  cancelGuestBooking: (...a: unknown[]) => cancelGuestBooking(...a),
}));

import { linkView } from "@/lib/domain/reservations/link-view";
import { BookingConfirmation } from "./BookingConfirmation";
import { CancelBooking } from "./CancelBooking";

const booking = (over: Partial<ReservationLookup> = {}): ReservationLookup => ({
  starts_at: "2026-12-27T18:30:00Z",
  ends_at: "2026-12-27T20:30:00Z",
  party: 4,
  first_name: "Ana",
  status: "booked",
  restaurant_name: "Bistro Central",
  restaurant_phone: "+40 21 555 0101",
  ...over,
});

const NOW = Date.parse("2026-12-27T10:00:00Z");

function show(b: ReservationLookup, closed = false) {
  return render(
    <BookingConfirmation
      booking={b}
      view={linkView(b, NOW)}
      timeZone="Europe/Bucharest"
      calendarHref="/r/bistro/book/tok/calendar.ics"
      bookHref="/r/bistro/book"
      cancel={<button>cancel-slot</button>}
      closed={closed}
    />,
  );
}

describe("BookingConfirmation of an erased booking (spec 007 AC 5)", () => {
  const ended = () =>
    booking({ status: "ended", first_name: null, starts_at: "2026-12-20T18:30:00Z" });

  it("says the booking has ended, with the restaurant's name and phone and nothing else", () => {
    show(ended());
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("This booking has ended.");
    expect(screen.getByText("Bistro Central")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Call the restaurant: +40 21 555 0101" })).toBeTruthy();
    // no details, no cancel, no calendar file
    expect(screen.queryByText("Guests")).toBeNull();
    expect(screen.queryByText("When")).toBeNull();
    expect(screen.queryByText("Name")).toBeNull();
    expect(screen.queryByRole("link", { name: "Add to calendar" })).toBeNull();
    expect(screen.queryByText("cancel-slot")).toBeNull();
    expect(screen.queryByRole("link", { name: "Book another table" })).toBeNull();
  });

  it("leaves the name row out of any view whose first name is null", () => {
    show(booking({ first_name: null }));
    expect(screen.queryByText("Name")).toBeNull();
    expect(screen.getByText("Guests")).toBeTruthy();
  });
});

describe("BookingConfirmation of a deactivated restaurant (spec 009 amendment 3, AC 11)", () => {
  it("shows the closed notice with the phone of reservation_lookup, and keeps calendar and cancel", () => {
    show(booking(), true);
    expect(screen.getByTestId("closed-notice").textContent).toContain(
      "The restaurant is temporarily closed online. Contact it directly: +40 21 555 0101.",
    );
    expect(screen.getByRole("link", { name: "Add to calendar" })).toBeTruthy();
    expect(screen.getByText("cancel-slot")).toBeTruthy();
  });

  it("ends the sentence at 'directly.' when the restaurant has no phone", () => {
    show(booking({ restaurant_phone: null }), true);
    const text = screen.getByTestId("closed-notice").textContent ?? "";
    expect(text).toContain("Contact it directly.");
    expect(text).not.toContain("directly:");
  });

  it("does not offer 'Book again' (the booking page is closed)", () => {
    show(booking({ status: "cancelled" }), true);
    expect(screen.queryByRole("link", { name: /Book again/i })).toBeNull();
  });

  it("shows no notice for an active restaurant", () => {
    show(booking());
    expect(screen.queryByTestId("closed-notice")).toBeNull();
  });
});

describe("BookingConfirmation", () => {
  it("confirms a booked booking with the facts, calendar, cancel and phone", () => {
    show(booking());
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your booking is confirmed");
    const text = document.body.textContent ?? "";
    expect(text).toContain("Bistro Central");
    expect(text).toContain("Sunday, 27 Dec · 20:30");
    expect(text).toContain("Ana");
    expect(screen.getByRole("link", { name: "Add to calendar" }).getAttribute("href")).toBe(
      "/r/bistro/book/tok/calendar.ics",
    );
    expect(screen.getByText("cancel-slot")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /Call the restaurant: \+40 21 555 0101/ }),
    ).toBeTruthy();
  });

  it("uses neutral copy for a request (the channel is not in the lookup)", () => {
    show(booking({ status: "requested" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Booking request received");
    expect(screen.queryByRole("link", { name: "Add to calendar" })).toBeNull();
    expect(screen.queryByText(/confirm by/)).toBeNull();
  });

  it("says not confirmed, please call for a request past its start", () => {
    show(booking({ status: "requested", starts_at: "2026-12-27T08:00:00Z" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Not confirmed, please call",
    );
    expect(screen.queryByText("cancel-slot")).toBeNull();
  });

  it.each([
    ["cancelled", "Your booking is cancelled"],
    ["declined", "Your booking was not confirmed"],
    ["no_show", "Booking closed"],
    ["seated", "You are seated"],
  ] as const)("shows %s without actions", (status, title) => {
    show(booking({ status }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title);
    expect(screen.queryByText("cancel-slot")).toBeNull();
    expect(screen.queryByRole("link", { name: "Add to calendar" })).toBeNull();
  });

  it("tells the guest to call when a booked booking has started", () => {
    show(booking({ starts_at: "2026-12-27T08:00:00Z" }));
    expect(screen.getByText(/Please call the restaurant/)).toBeTruthy();
    expect(screen.queryByText("cancel-slot")).toBeNull();
  });

  it("marks the state with an icon as well as the title", () => {
    show(booking());
    expect(screen.getByTestId("booking-status-icon").querySelector("svg")).toBeTruthy();
  });
});

describe("CancelBooking", () => {
  beforeEach(() => vi.clearAllMocks());
  const click = async (el: Element) => {
    await act(async () => {
      fireEvent.click(el);
    });
  };

  it("asks first, then cancels and refreshes", async () => {
    cancelGuestBooking.mockResolvedValue({ ok: true, data: { status: "cancelled" } });
    render(<CancelBooking slug="bistro" token={"a".repeat(32)} />);
    await click(screen.getByRole("button", { name: "Cancel booking" }));
    expect(screen.getByText("Cancel this booking?")).toBeTruthy();
    expect(cancelGuestBooking).not.toHaveBeenCalled();
    await click(screen.getByRole("button", { name: "Cancel booking" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(cancelGuestBooking).toHaveBeenCalledWith("bistro", { token: "a".repeat(32) });
  });

  it("keep booking goes back without calling the server", async () => {
    render(<CancelBooking slug="bistro" token={"a".repeat(32)} />);
    await click(screen.getByRole("button", { name: "Cancel booking" }));
    await click(screen.getByRole("button", { name: "Keep booking" }));
    expect(screen.getByRole("button", { name: "Cancel booking" })).toBeTruthy();
    expect(cancelGuestBooking).not.toHaveBeenCalled();
  });

  it("already_started says to call", async () => {
    cancelGuestBooking.mockResolvedValue({
      ok: false,
      error: { code: "already_started", message: "x" },
    });
    render(<CancelBooking slug="bistro" token={"a".repeat(32)} />);
    await click(screen.getByRole("button", { name: "Cancel booking" }));
    await click(screen.getByRole("button", { name: "Cancel booking" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Please call the restaurant");
    expect(refresh).not.toHaveBeenCalled();
  });
});
