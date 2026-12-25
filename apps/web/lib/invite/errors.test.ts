import { describe, expect, it } from "vitest";
import { INVITE_ERROR_CODES } from "@repo/shared";
import { mapInviteRpcError } from "./errors";

describe("mapInviteRpcError", () => {
  it("tells a different email apart, and keeps every other refusal generic", () => {
    expect(mapInviteRpcError(INVITE_ERROR_CODES.invite_email_mismatch)).toBe("email_mismatch");
    for (const code of [
      "email_not_verified",
      "invite_not_found",
      "invite_accepted",
      "invite_revoked",
      "invite_not_sent",
      "invite_expired",
      "invite_demo",
    ] as const) {
      expect(mapInviteRpcError(INVITE_ERROR_CODES[code])).toBe("invite_unusable");
    }
  });
  it("maps a restaurant deleted at the same moment (23503) to unusable", () => {
    expect(mapInviteRpcError("23503")).toBe("invite_unusable");
  });
  it("maps session and input errors, and anything else to unavailable", () => {
    expect(mapInviteRpcError(INVITE_ERROR_CODES.forbidden)).toBe("signed_out");
    expect(mapInviteRpcError(INVITE_ERROR_CODES.invalid_input)).toBe("invalid_input");
    expect(mapInviteRpcError("XX000")).toBe("unavailable");
    expect(mapInviteRpcError(undefined)).toBe("unavailable");
  });
});
