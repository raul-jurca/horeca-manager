import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { getPushConfig } from "@/lib/queue/push-config";
import { readVapid } from "./vapid";

const all = {
  VAPID_PUBLIC_KEY: " pub ",
  VAPID_PRIVATE_KEY: "priv",
  VAPID_SUBJECT: "mailto:a@b.co",
};

describe("readVapid", () => {
  it("reads the three vars, trimmed", () => {
    expect(readVapid(all as never)).toEqual({
      subject: "mailto:a@b.co",
      publicKey: "pub",
      privateKey: "priv",
    });
  });
  it.each(["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"])("is null without %s", (k) => {
    expect(readVapid({ ...all, [k]: undefined } as never)).toBeNull();
    expect(readVapid({ ...all, [k]: "  " } as never)).toBeNull();
  });
  it("is null with nothing set (CI)", () => {
    expect(readVapid({} as never)).toBeNull();
  });
});

describe("getPushConfig", () => {
  it("is enabled with the public key only (never the private key)", () => {
    const cfg = getPushConfig(all as never);
    expect(cfg).toEqual({ enabled: true, publicKey: "pub" });
    expect(JSON.stringify(cfg)).not.toContain("priv");
    expect(JSON.stringify(cfg)).not.toContain("mailto");
  });
  it.each(["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"])(
    "is disabled without %s",
    (k) => {
      expect(getPushConfig({ ...all, [k]: undefined } as never)).toEqual({
        enabled: false,
        publicKey: null,
      });
    },
  );
  it("is disabled with no env at all", () => {
    expect(getPushConfig({} as never)).toEqual({ enabled: false, publicKey: null });
  });
});
