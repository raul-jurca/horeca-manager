import { describe, expect, it } from "vitest";
import { ADMIN_ERROR_CODES } from "@repo/shared";
import { mapAdminRpcError } from "./errors";

describe("mapAdminRpcError", () => {
  it("maps every admin error code to its own action error", () => {
    for (const [name, code] of Object.entries(ADMIN_ERROR_CODES)) {
      expect(mapAdminRpcError(code)).toBe(name);
    }
  });

  it("does not read a stray foreign-key error as tenant_not_empty (only deleteTenant does)", () => {
    expect(mapAdminRpcError("23503")).toBe("unavailable");
  });

  it("maps anything else to unavailable, never leaking the database text", () => {
    expect(mapAdminRpcError("XX000")).toBe("unavailable");
    expect(mapAdminRpcError(undefined)).toBe("unavailable");
  });
});
