import { describe, expect, it } from "vitest";
import { SETTINGS_ACTION_ERRORS } from "@/lib/manage/settings-errors";
import { settingsErrorText } from "./manage-settings";

describe("settingsErrorText", () => {
  it("has a sentence for every error key, with no placeholder left", () => {
    for (const key of SETTINGS_ACTION_ERRORS) {
      const text = settingsErrorText(key);
      expect(text, key).toMatch(/\S/);
      expect(text, key).not.toMatch(/[{}]/);
    }
  });

  it("names the field an owner-only error is about", () => {
    expect(settingsErrorText("owner_only", { detail: "country" })).toContain("country");
    expect(settingsErrorText("owner_only", { detail: "timezone" })).toContain("timezone");
  });

  it("points an overlap at the day (0 = Monday)", () => {
    expect(settingsErrorText("hours_overlap", { detail: "0" })).toContain("Monday");
    expect(settingsErrorText("hours_overlap", { detail: "6" })).toContain("Sunday");
  });

  it("explains what blocks the timezone", () => {
    const text = settingsErrorText("timezone_blocked", { blockers: ["orders", "queue"] });
    expect(text).toContain("an order is open");
    expect(text).toContain("someone is waiting in the queue");
    expect(text).toContain("Close open orders, move future bookings and clear the queue first");
  });

  it("says the category must be emptied first", () => {
    expect(settingsErrorText("category_not_empty")).toBe("Move or delete its items first.");
  });
});
