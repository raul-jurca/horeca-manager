import { describe, expect, it } from "vitest";
import { ADMIN_ERROR_CODES } from "@repo/shared";
import { mapAdminRpcError } from "./errors";

describe("mapAdminRpcError", () => {
  it("maps every admin error code to its own action error", () => {
    for (const [name, code] of Object.entries(ADMIN_ERROR_CODES)) {
      expect(mapAdminRpcError(code)).toBe(name);
    }
  });

  it("maps a stray foreign-key error to tenant_not_empty", () => {
    expect(mapAdminRpcError("23503")).toBe("tenant_not_empty");
  });

  it("maps anything else to unavailable, never leaking the database text", () => {
    expect(mapAdminRpcError("XX000")).toBe("unavailable");
    expect(mapAdminRpcError(undefined)).toBe("unavailable");
  });
});
