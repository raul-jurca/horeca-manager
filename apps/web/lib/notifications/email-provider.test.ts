import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { emailProviderConfigured, parseSender, readEmailProvider } from "./email-provider";

describe("readEmailProvider", () => {
  it("is null with no variables", () => {
    expect(readEmailProvider({})).toBeNull();
    expect(emailProviderConfigured({})).toBe(false);
  });
  it("needs both RESEND_API_KEY and EMAIL_FROM", () => {
    expect(readEmailProvider({ RESEND_API_KEY: "k" })).toBeNull();
    expect(readEmailProvider({ EMAIL_FROM: "a@b.co" })).toBeNull();
    expect(readEmailProvider({ RESEND_API_KEY: " k ", EMAIL_FROM: " a@b.co " })).toEqual({
      kind: "resend",
      apiKey: "k",
      from: "a@b.co",
    });
  });
  it("accepts Mailpit on loopback only", () => {
    expect(readEmailProvider({ MAILPIT_URL: "http://localhost:54324" })).toMatchObject({
      kind: "mailpit",
      url: "http://localhost:54324",
    });
    expect(readEmailProvider({ MAILPIT_URL: "http://[::1]:8025" })).toMatchObject({
      kind: "mailpit",
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(readEmailProvider({ MAILPIT_URL: "http://10.0.0.5:8025" })).toBeNull();
    expect(readEmailProvider({ MAILPIT_URL: "ftp://localhost" })).toBeNull();
    expect(readEmailProvider({ MAILPIT_URL: "not a url" })).toBeNull();
  });
});

describe("parseSender", () => {
  it("splits a name and an address", () => {
    expect(parseSender('"Bistro, Inc" <hi@b.co>')).toEqual({
      email: "hi@b.co",
      name: "Bistro, Inc",
    });
    expect(parseSender("Bistro <hi@b.co>")).toEqual({ email: "hi@b.co", name: "Bistro" });
    expect(parseSender("hi@b.co")).toEqual({ email: "hi@b.co", name: null });
    expect(parseSender("<hi@b.co>")).toEqual({ email: "hi@b.co", name: null });
  });
});
