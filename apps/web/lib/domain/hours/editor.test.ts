import { replaceHoursInputSchema } from "@repo/shared";
import { describe, expect, it } from "vitest";
import { ALL_DAY_ROWS, editorFromRows, isAllDay, rowsFromEditor, setAllDay } from "./editor";

const r = (weekday: number, opens_at: string, closes_at: string) => ({
  weekday,
  opens_at,
  closes_at,
});

describe("isAllDay", () => {
  it("is two touching rows covering 00:00 to 24:00", () => {
    expect(isAllDay(ALL_DAY_ROWS)).toBe(true);
    expect(isAllDay([r(0, "12:00:00", "00:00:00"), r(0, "00:00:00", "12:00:00")])).toBe(true);
    expect(isAllDay([r(0, "00:00", "06:15"), r(0, "06:15", "00:00")])).toBe(true);
  });
  it("is not a single row, a gap, three rows, or not starting at midnight", () => {
    expect(isAllDay([r(0, "00:00", "23:45")])).toBe(false);
    expect(isAllDay([r(0, "00:00", "12:00"), r(0, "12:15", "00:00")])).toBe(false);
    expect(isAllDay([r(0, "00:00", "08:00"), r(0, "08:00", "16:00"), r(0, "16:00", "00:00")])).toBe(
      false,
    );
    expect(isAllDay([r(0, "06:00", "12:00"), r(0, "12:00", "00:00")])).toBe(false);
    expect(isAllDay([r(0, "00:00", "12:00"), r(0, "12:00", "02:00")])).toBe(false);
    expect(isAllDay([])).toBe(false);
  });
});

describe("editorFromRows / rowsFromEditor", () => {
  it("an empty week is seven closed days", () => {
    const week = editorFromRows([]);
    expect(week).toHaveLength(7);
    expect(week.every((d) => !d.allDay && d.periods.length === 0)).toBe(true);
    expect(week.map((d) => d.weekday)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(rowsFromEditor(week)).toEqual([]);
  });

  it("sorts periods, trims seconds, keeps an overnight row on its start day", () => {
    const week = editorFromRows([
      r(4, "18:00:00", "02:00:00"),
      r(4, "11:00:00", "15:00:00"),
      r(6, "10:00", "22:00"),
    ]);
    expect(week[4]).toEqual({
      weekday: 4,
      allDay: false,
      periods: [
        { opens_at: "11:00", closes_at: "15:00" },
        { opens_at: "18:00", closes_at: "02:00" },
      ],
    });
    expect(week[0]!.periods).toEqual([]);
  });

  it("shows two touching all-day rows as one 'Open all day' day and writes them back", () => {
    const rows = [r(2, "00:00", "12:00"), r(2, "12:00", "00:00"), r(3, "10:00", "22:00")];
    const week = editorFromRows(rows);
    expect(week[2]).toEqual({ weekday: 2, allDay: true, periods: [] });
    expect(rowsFromEditor(week)).toEqual([
      r(2, "00:00", "12:00"),
      r(2, "12:00", "00:00"),
      r(3, "10:00", "22:00"),
    ]);
  });

  it("round-trips a week and the output passes the schema of the definer call", () => {
    const rows = [
      r(0, "11:00", "15:00"),
      r(0, "18:00", "02:00"),
      r(1, "00:00", "12:00"),
      r(1, "12:00", "00:00"),
      r(6, "12:00", "00:00"),
    ];
    const out = rowsFromEditor(editorFromRows(rows));
    expect(out).toEqual(rows);
    expect(replaceHoursInputSchema.safeParse({ rows: out }).success).toBe(true);
  });

  it("a day of three rows that happen to touch stays a list of periods", () => {
    const week = editorFromRows([
      r(0, "00:00", "08:00"),
      r(0, "08:00", "16:00"),
      r(0, "16:00", "00:00"),
    ]);
    expect(week[0]!.allDay).toBe(false);
    expect(week[0]!.periods).toHaveLength(3);
  });
});

describe("setAllDay", () => {
  it("on drops the periods; off gives one starter period; closed stays closed when off", () => {
    const day = { weekday: 1, allDay: false, periods: [{ opens_at: "10:00", closes_at: "20:00" }] };
    expect(setAllDay(day, true)).toEqual({ weekday: 1, allDay: true, periods: [] });
    expect(setAllDay({ weekday: 1, allDay: true, periods: [] }, false).periods).toEqual([
      { opens_at: "12:00", closes_at: "23:00" },
    ]);
    expect(setAllDay(day, false)).toEqual(day);
  });
});
