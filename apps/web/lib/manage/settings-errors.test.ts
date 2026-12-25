import { describe, expect, it } from "vitest";
import { mapSettingsRpcError } from "./settings-errors";

const e = (code: string, details?: string | null) => ({ code, details });

describe("mapSettingsRpcError", () => {
  it.each([
    [e("42501"), { ok: false, error: "forbidden" }],
    [e("42501", "timezone"), { ok: false, error: "owner_only", detail: "timezone" }],
    [e("42501", "country"), { ok: false, error: "owner_only", detail: "country" }],
    [e("42501", "role_rule"), { ok: false, error: "forbidden" }],
    [e("22023"), { ok: false, error: "invalid_input" }],
    [e("22023", "phone"), { ok: false, error: "invalid_input", detail: "phone" }],
    [e("MG001", "3"), { ok: false, error: "hours_overlap", detail: "3" }],
    [e("MG002", "items"), { ok: false, error: "category_not_empty" }],
    [e("22023", "item_ids"), { ok: false, error: "invalid_input", detail: "item_ids" }],
    [e("22023", "title"), { ok: false, error: "invalid_input", detail: "title" }],
    [e("MG009", "item_ids"), { ok: false, error: "too_many_public_items" }],
    [e("MG010"), { ok: false, error: "not_found" }],
    [e("MG010", "item_ids"), { ok: false, error: "not_found" }],
    [e("MG017", "reauth"), { ok: false, error: "reauth_required" }],
    [e("MG014", "profile"), { ok: false, error: "demo_locked", detail: "profile" }],
    [e("PL001", "menu_admin"), { ok: false, error: "not_in_plan" }],
    [e("XX000"), { ok: false, error: "unavailable" }],
    [{}, { ok: false, error: "unavailable" }],
    [null, { ok: false, error: "unavailable" }],
    [undefined, { ok: false, error: "unavailable" }],
  ])("%j -> %j", (error, expected) => {
    expect(mapSettingsRpcError(error)).toEqual(expected);
  });

  it("drops a detail that is not a known field or weekday", () => {
    expect(mapSettingsRpcError(e("22023", "secret internal value"))).toEqual({
      ok: false,
      error: "invalid_input",
    });
    expect(mapSettingsRpcError(e("MG001", "9"))).toEqual({ ok: false, error: "hours_overlap" });
    expect(mapSettingsRpcError(e("42501", "profile"))).toEqual({ ok: false, error: "forbidden" });
  });

  it("MG008 lists what blocks the timezone change, dropping unknown words", () => {
    expect(mapSettingsRpcError(e("MG008", "orders,reservations,queue"))).toEqual({
      ok: false,
      error: "timezone_blocked",
      blockers: ["orders", "reservations", "queue"],
    });
    expect(mapSettingsRpcError(e("MG008", "queue,bogus"))).toEqual({
      ok: false,
      error: "timezone_blocked",
      blockers: ["queue"],
    });
    expect(mapSettingsRpcError(e("MG008", null))).toEqual({
      ok: false,
      error: "timezone_blocked",
      blockers: [],
    });
  });

  it("does not map MG codes of other parts to a settings key", () => {
    for (const code of ["MG003", "MG004", "MG005", "MG006", "MG007"]) {
      expect(mapSettingsRpcError(e(code)).error).toBe("unavailable");
    }
  });

  it("MG017 (no live manage session) -> reauth_required", () => {
    expect(mapSettingsRpcError({ code: "MG017", details: "reauth" })).toEqual({
      ok: false,
      error: "reauth_required",
    });
  });
});
