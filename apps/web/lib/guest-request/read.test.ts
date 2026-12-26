import { describe, expect, it, vi } from "vitest";
import { readGuestRequestStatus } from "./read";

const ROW = {
  table_label: "S2",
  restaurant_name: "Bistro",
  feature_enabled: true,
  accepting: true,
  requests: [],
};
const client = (res: unknown) => ({ rpc: vi.fn().mockResolvedValue(res) });

describe("readGuestRequestStatus", () => {
  it("asks guest_request_status with the slug and the code", async () => {
    const c = client({ data: [ROW], error: null });
    expect(await readGuestRequestStatus(c, "bistro", "tok")).toEqual({ kind: "ok", status: ROW });
    expect(c.rpc).toHaveBeenCalledWith("guest_request_status", {
      p_slug: "bistro",
      p_token: "tok",
    });
  });

  it("GR001 is gone, by message or by code: unknown, replaced and foreign look the same", async () => {
    expect(
      await readGuestRequestStatus(
        client({ data: null, error: { message: "not_found" } }),
        "b",
        "t",
      ),
    ).toEqual({ kind: "gone" });
    expect(
      await readGuestRequestStatus(client({ data: null, error: { code: "GR001" } }), "b", "t"),
    ).toEqual({ kind: "gone" });
  });

  it("any other failure is an error, not gone", async () => {
    expect(
      await readGuestRequestStatus(
        client({ data: null, error: { message: "tenant_deactivated", code: "QU010" } }),
        "b",
        "t",
      ),
    ).toMatchObject({ kind: "error" });
    expect(
      await readGuestRequestStatus(client({ data: [{ nope: 1 }], error: null }), "b", "t"),
    ).toMatchObject({
      kind: "error",
    });
    const throwing = { rpc: vi.fn().mockRejectedValue(new Error("offline")) };
    expect(await readGuestRequestStatus(throwing, "b", "t")).toMatchObject({ kind: "error" });
  });
});
