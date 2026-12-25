// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MONEY_FORMAT, type ManageProfile } from "@repo/shared";
import { editorFromRows } from "@/lib/domain/hours/editor";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const a = vi.hoisted(() => ({ profile: vi.fn(), money: vi.fn(), hours: vi.fn() }));
vi.mock("@/app/r/[tenant]/manage/settings/actions", () => ({
  updateProfileAction: a.profile,
  updateMoneyDisplayAction: a.money,
  replaceHoursAction: a.hours,
}));

import { HoursEditor } from "./HoursEditor";
import { MoneyForm } from "./MoneyForm";
import { ProfileForm } from "./ProfileForm";

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const profile: ManageProfile = {
  id: "00000000-0000-4000-8000-000000000001",
  slug: "bistro",
  name: "Bistro",
  description: "Warm",
  address: "Str. 1",
  phone: "+40 21 555 0101",
  timezone: "Europe/Bucharest",
  country: "RO",
};
const countries = [
  { code: "DE", dialCode: "49" },
  { code: "RO", dialCode: "40" },
];
const zones = ["Europe/Berlin", "Europe/Bucharest"];

function renderProfile(role: "owner" | "manager", isDemo = false) {
  return render(
    <ProfileForm
      slug="bistro"
      profile={profile}
      viewerRole={role}
      isDemo={isDemo}
      timezones={zones}
      countries={countries}
    />,
  );
}

describe("ProfileForm", () => {
  it("lets an owner change the timezone and country and sends them", async () => {
    a.profile.mockResolvedValue({ ok: true, data: profile });
    renderProfile("owner");
    fireEvent.change(screen.getByLabelText("Timezone"), { target: { value: "Europe/Berlin" } });
    fireEvent.change(screen.getByLabelText("Country"), { target: { value: "DE" } });
    expect(screen.getByText(/Phone numbers typed from now on use \+49/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    await waitFor(() => expect(a.profile).toHaveBeenCalled());
    expect(a.profile).toHaveBeenCalledWith("bistro", {
      name: "Bistro",
      description: "Warm",
      address: "Str. 1",
      phone: "+40 21 555 0101",
      timezone: "Europe/Berlin",
      country: "DE",
    });
    expect(await screen.findByText(/Profile saved/)).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
  });

  it("shows no phone hint while the country is unchanged", () => {
    renderProfile("owner");
    expect(screen.queryByText(/Phone numbers typed from now on/)).toBeNull();
  });

  it("shows the timezone and country read-only to a manager and never sends them", async () => {
    a.profile.mockResolvedValue({ ok: true, data: profile });
    renderProfile("manager");
    expect(screen.queryByLabelText("Timezone")).toBeNull();
    expect(screen.queryByLabelText("Country")).toBeNull();
    expect(screen.getByText("Europe/Bucharest")).toBeTruthy();
    expect(screen.getAllByText("Only an owner can change this.")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText(/Restaurant name/), { target: { value: "Bistro 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    await waitFor(() => expect(a.profile).toHaveBeenCalled());
    const sent = a.profile.mock.calls[0]![1];
    expect(sent).toEqual({
      name: "Bistro 2",
      description: "Warm",
      address: "Str. 1",
      phone: "+40 21 555 0101",
    });
    expect("timezone" in sent || "country" in sent).toBe(false);
  });

  it("explains what blocks a timezone change", async () => {
    a.profile.mockResolvedValue({
      ok: false,
      error: "timezone_blocked",
      blockers: ["orders", "reservations"],
    });
    renderProfile("owner");
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("an order is open");
    expect(alert.textContent).toContain("a reservation is waiting or booked");
    expect(alert.textContent).toContain(
      "Close open orders, move future bookings and clear the queue first",
    );
  });

  it("says owner_only and the demo lock in words", async () => {
    a.profile.mockResolvedValueOnce({ ok: false, error: "owner_only", detail: "country" });
    renderProfile("owner");
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "Only an owner can change the country",
      ),
    );
    a.profile.mockResolvedValueOnce({ ok: false, error: "demo_locked", detail: "profile" });
    // The button says "Saving…" until the action settles, a moment after the result line shows.
    fireEvent.click(await screen.findByRole("button", { name: "Save profile" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("demo restaurant"));
  });

  it("marks the phone field on an invalid_input about it", async () => {
    a.profile.mockResolvedValue({ ok: false, error: "invalid_input", detail: "phone" });
    renderProfile("owner");
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    const phone = await screen.findByLabelText(/^Phone/);
    await waitFor(() => expect(phone.getAttribute("aria-invalid")).toBe("true"));
  });

  it.each([
    ["description", "Description", /Up to 500 characters/],
    ["address", /^Address/, /Up to 200 characters/],
    ["name", /Restaurant name/, /Type a name/],
    ["timezone", "Timezone", /Choose a timezone/],
    ["country", "Country", /Choose a country/],
  ] as const)("marks and focuses the %s field the server names", async (detail, label, text) => {
    a.profile.mockResolvedValue({ ok: false, error: "invalid_input", detail });
    renderProfile("owner");
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    const field = screen.getByLabelText(label);
    await waitFor(() => expect(field.getAttribute("aria-invalid")).toBe("true"));
    expect(screen.getByText(text)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(field));
  });

  it("makes the text read-only on the demo restaurant, with a note", () => {
    renderProfile("manager", true);
    expect(
      screen.getByText(/demo restaurant: the name, description, address and phone are read-only/),
    ).toBeTruthy();
    expect((screen.getByLabelText(/Restaurant name/) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Description") as HTMLTextAreaElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save profile" })).toBeNull();
  });

  it("keeps the owner's timezone and country editable on the demo restaurant", () => {
    renderProfile("owner", true);
    expect((screen.getByLabelText(/Restaurant name/) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Timezone") as HTMLSelectElement).disabled).toBe(false);
    expect(screen.getByRole("button", { name: "Save profile" })).toBeTruthy();
  });
});

const week = (rows: { weekday: number; opens_at: string; closes_at: string }[]) =>
  editorFromRows(rows);
const dayOf = (name: string) => screen.getByRole("group", { name });

describe("HoursEditor", () => {
  it("shows Closed, periods and Open all day per day", () => {
    render(
      <HoursEditor
        slug="bistro"
        initial={week([
          { weekday: 0, opens_at: "09:00", closes_at: "17:00" },
          { weekday: 1, opens_at: "00:00", closes_at: "12:00" },
          { weekday: 1, opens_at: "12:00", closes_at: "00:00" },
        ])}
      />,
    );
    expect(within(dayOf("Monday")).getByLabelText("Opens Monday, period 1")).toHaveProperty(
      "value",
      "09:00",
    );
    const tuesday = dayOf("Tuesday");
    expect((within(tuesday).getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
    expect(within(tuesday).queryByLabelText(/Opens/)).toBeNull();
    expect(within(dayOf("Wednesday")).getByText("Closed")).toBeTruthy();
  });

  it("saves all-day as two touching rows, and a closed week as none", async () => {
    a.hours.mockResolvedValue({ ok: true, data: week([]) });
    render(<HoursEditor slug="bistro" initial={week([])} />);
    fireEvent.click(within(dayOf("Friday")).getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Save opening hours" }));
    await waitFor(() => expect(a.hours).toHaveBeenCalled());
    expect(a.hours.mock.calls[0]![1].rows).toEqual([
      { weekday: 4, opens_at: "00:00", closes_at: "12:00" },
      { weekday: 4, opens_at: "12:00", closes_at: "00:00" },
    ]);
  });

  it("saves a week whose only period was removed as a closed week", async () => {
    a.hours.mockResolvedValue({ ok: true, data: week([]) });
    render(
      <HoursEditor
        slug="bistro"
        initial={week([{ weekday: 4, opens_at: "09:00", closes_at: "17:00" }])}
      />,
    );
    fireEvent.click(within(dayOf("Friday")).getByRole("button", { name: /Remove/ }));
    expect(within(dayOf("Friday")).getByText("Closed")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save opening hours" }));
    await waitFor(() => expect(a.hours).toHaveBeenCalled());
    expect(a.hours.mock.calls[0]![1].rows).toEqual([]);
  });

  it("adds a period, labels an overnight one and saves it", async () => {
    a.hours.mockResolvedValue({ ok: true, data: week([]) });
    render(<HoursEditor slug="bistro" initial={week([])} />);
    const sat = dayOf("Saturday");
    fireEvent.click(within(sat).getByRole("button", { name: "Add hours: Saturday" }));
    fireEvent.change(within(sat).getByLabelText("Opens Saturday, period 1"), {
      target: { value: "18:00" },
    });
    fireEvent.change(within(sat).getByLabelText("Closes Saturday, period 1"), {
      target: { value: "02:00" },
    });
    expect(within(sat).getByText("Closes after midnight, the next day")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save opening hours" }));
    await waitFor(() => expect(a.hours).toHaveBeenCalled());
    expect(a.hours.mock.calls[0]![1].rows).toEqual([
      { weekday: 5, opens_at: "18:00", closes_at: "02:00" },
    ]);
  });

  it("points an overlap error at the day", async () => {
    a.hours.mockResolvedValue({ ok: false, error: "hours_overlap", detail: "2" });
    render(
      <HoursEditor
        slug="bistro"
        initial={week([{ weekday: 2, opens_at: "09:00", closes_at: "17:00" }])}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save opening hours" }));
    await waitFor(() =>
      expect(within(dayOf("Wednesday")).getByText(/overlap on Wednesday/)).toBeTruthy(),
    );
    expect(dayOf("Wednesday").getAttribute("aria-describedby")).toBeTruthy();
    expect(within(dayOf("Thursday")).queryByText(/overlap/)).toBeNull();
  });

  it("refuses a period that opens and closes at the same time without calling the server", () => {
    render(
      <HoursEditor
        slug="bistro"
        initial={week([{ weekday: 0, opens_at: "09:00", closes_at: "17:00" }])}
      />,
    );
    fireEvent.change(screen.getByLabelText("Closes Monday, period 1"), {
      target: { value: "09:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save opening hours" }));
    expect(a.hours).not.toHaveBeenCalled();
    expect(screen.getAllByText(/must differ/).length).toBeGreaterThan(0);
  });

  it("tells that bookings already made stay", () => {
    render(<HoursEditor slug="bistro" initial={week([])} />);
    expect(
      screen.getByText(/Bookings already made stay; check To confirm in Reservations/),
    ).toBeTruthy();
  });
});

describe("MoneyForm", () => {
  it("previews 0,50 / 42,00 / 1.234,50 in the proposed format as it changes", () => {
    render(<MoneyForm slug="bistro" money={DEFAULT_MONEY_FORMAT} />);
    const texts = () =>
      screen.getAllByTestId("money-preview").map((n) => n.textContent!.replace(/\u00a0/g, " "));
    expect(texts()).toEqual(["0,50 lei", "42,00 lei", "1.234,50 lei"]);
    fireEvent.change(screen.getByLabelText(/Currency symbol/), { target: { value: "€" } });
    fireEvent.change(screen.getByLabelText("Symbol position"), { target: { value: "prefix" } });
    fireEvent.change(screen.getByLabelText("Decimal separator"), { target: { value: "." } });
    fireEvent.change(screen.getByLabelText("Thousands separator"), { target: { value: "," } });
    fireEvent.click(screen.getByLabelText("Space between symbol and amount"));
    expect(texts()).toEqual(["€0.50", "€42.00", "€1,234.50"]);
    fireEvent.click(screen.getByLabelText("Space between symbol and amount"));
    expect(texts()[1]).toBe("€ 42.00");
  });

  it("shows the currency read-only and blocks equal separators", () => {
    render(<MoneyForm slug="bistro" money={DEFAULT_MONEY_FORMAT} />);
    expect(screen.getByText("RON")).toBeTruthy();
    expect(screen.getByText(/Set by the platform/)).toBeTruthy();
    expect(screen.queryByLabelText("Currency")).toBeNull();
    fireEvent.change(screen.getByLabelText("Thousands separator"), { target: { value: "," } });
    expect(screen.getByText("The two separators must differ.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save format" }));
    expect(a.money).not.toHaveBeenCalled();
  });

  it("saves the proposed format", async () => {
    a.money.mockResolvedValue({ ok: true, data: DEFAULT_MONEY_FORMAT });
    render(<MoneyForm slug="bistro" money={DEFAULT_MONEY_FORMAT} />);
    fireEvent.change(screen.getByLabelText(/Currency symbol/), { target: { value: "RON" } });
    fireEvent.click(screen.getByRole("button", { name: "Save format" }));
    await waitFor(() => expect(a.money).toHaveBeenCalled());
    expect(a.money.mock.calls[0]![1]).toMatchObject({
      symbol: "RON",
      decimal_separator: ",",
      thousands_separator: ".",
    });
    expect(await screen.findByText(/Amount format saved/)).toBeTruthy();
  });

  it("shows a failure as words", async () => {
    a.money.mockResolvedValue({ ok: false, error: "invalid_input", detail: "symbol" });
    render(<MoneyForm slug="bistro" money={DEFAULT_MONEY_FORMAT} />);
    fireEvent.click(screen.getByRole("button", { name: "Save format" }));
    await waitFor(() =>
      expect(
        screen
          .getAllByRole("alert")
          .some((a) => a.textContent?.includes("Check the highlighted fields")),
      ).toBe(true),
    );
  });
});
