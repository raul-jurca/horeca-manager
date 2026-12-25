import { afterEach, describe, expect, it, vi } from "vitest";
import { emailAdapter } from "./email";
import { phoneAdapter } from "./phone";
import type { OutgoingMessage } from "./types";

const msg = (channel: "email" | "phone"): OutgoingMessage => ({
  channel,
  recipient: "+40721234567",
  template: "reservation_confirmed",
  reservationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
  rendered: { subject: "S", text: "secret body Ana", html: "<p>secret body Ana</p>" },
});

afterEach(() => vi.restoreAllMocks());

describe("adapters", () => {
  it("phone is a stub that logs only the template id and the reservation id", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    expect(await phoneAdapter(msg("phone"))).toEqual({ outcome: "held", reason: "phone_stub" });
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).toContain("reservation_confirmed");
    expect(logged).toContain("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1");
    expect(logged).not.toContain("+4072");
    expect(logged).not.toContain("secret");
  });
  it("email holds and logs without the address or the body", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    expect(await emailAdapter(msg("email"))).toMatchObject({ outcome: "held" });
    expect(log.mock.calls.flat().join(" ")).not.toContain("secret");
  });
});
