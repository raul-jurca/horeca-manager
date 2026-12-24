// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { groupHoursByWeekday } from "@/lib/domain/opening-status";
import { HoursTable } from "./HoursTable";

const days = groupHoursByWeekday([
  { weekday: 0, opens_at: "11:00:00", closes_at: "23:00:00" },
  { weekday: 4, opens_at: "12:00:00", closes_at: "01:00:00" },
  { weekday: 5, opens_at: "12:00:00", closes_at: "16:00:00" },
  { weekday: 5, opens_at: "18:00:00", closes_at: "23:00:00" },
]);

const row = (day: string) => screen.getByRole("row", { name: new RegExp(`^${day}`) });

describe("HoursTable", () => {
  it("lists seven days Monday first", () => {
    render(<HoursTable days={days} />);
    const names = screen.getAllByRole("rowheader").map((h) => h.textContent);
    expect(names).toEqual([
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ]);
  });

  it("says Closed on days without periods", () => {
    render(<HoursTable days={days} />);
    expect(within(row("Tuesday")).getByText("Closed")).toBeTruthy();
  });

  it("flags a period that ends after midnight", () => {
    render(<HoursTable days={days} />);
    expect(row("Friday").textContent).toContain("12:00 – 01:00");
    expect(within(row("Friday")).getByText("next day")).toBeTruthy();
    expect(within(row("Monday")).queryByText("next day")).toBeNull();
  });

  it("shows split shifts on separate lines", () => {
    render(<HoursTable days={days} />);
    expect(within(row("Saturday")).getAllByRole("listitem")).toHaveLength(2);
  });

  it("marks today with a label and aria-current, and nothing else", () => {
    render(<HoursTable days={days} today={2} />);
    expect(within(row("Wednesday")).getByText("Today")).toBeTruthy();
    expect(row("Wednesday").getAttribute("aria-current")).toBe("date");
    expect(screen.getAllByText("Today")).toHaveLength(1);
  });

  it("marks no row without today", () => {
    render(<HoursTable days={days} />);
    expect(screen.queryByText("Today")).toBeNull();
  });
});
