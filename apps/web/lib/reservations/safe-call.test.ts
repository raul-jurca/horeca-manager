import { describe, expect, it } from "vitest";
import { safeCall } from "./safe-call";

describe("safeCall", () => {
  it("passes a result through", async () => {
    await expect(safeCall(async () => ({ ok: true as const, data: 1 }))).resolves.toEqual({
      ok: true,
      data: 1,
    });
  });
  it("turns a rejection (403, expired session, network) into an error value", async () => {
    const res = await safeCall<number>(async () => {
      throw new Error("NEXT_HTTP_ERROR_FALLBACK;403");
    });
    expect(res).toMatchObject({ ok: false, error: { code: "internal" } });
    if (!res.ok) expect(res.error.message).toMatch(/Reload the page/);
  });
});
