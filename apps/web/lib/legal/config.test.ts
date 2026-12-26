import { describe, expect, it } from "vitest";
import { parseProcessors, readLegalConfig } from "./config";

describe("readLegalConfig", () => {
  it("is empty when nothing is set (the copy falls back to roles)", () => {
    expect(readLegalConfig({})).toEqual({
      operator: null,
      contactEmail: null,
      processors: { hosting: null, database: null, email: null },
    });
  });
  it("reads the three variables and cleans them", () => {
    expect(
      readLegalConfig({
        LEGAL_OPERATOR_NAME: "  Acme\n SRL ",
        LEGAL_CONTACT_EMAIL: "privacy@acme.example",
        LEGAL_PROCESSORS: "hosting=Vercel Inc.; database = Supabase ;email=Resend",
      }),
    ).toEqual({
      operator: "Acme SRL",
      contactEmail: "privacy@acme.example",
      processors: { hosting: "Vercel Inc.", database: "Supabase", email: "Resend" },
    });
  });
  it("drops a contact that is not an email address", () => {
    expect(readLegalConfig({ LEGAL_CONTACT_EMAIL: "<script>x@y.zz" }).contactEmail).toBeNull();
    expect(readLegalConfig({ LEGAL_CONTACT_EMAIL: "no at sign" }).contactEmail).toBeNull();
  });
  it("bounds the length of a value", () => {
    expect(readLegalConfig({ LEGAL_OPERATOR_NAME: "x".repeat(500) }).operator).toHaveLength(120);
  });
});

describe("parseProcessors", () => {
  it("ignores unknown roles, parts without a value and parts without an equals sign", () => {
    expect(parseProcessors("cdn=Acme;hosting=;database;email=Resend")).toEqual({
      hosting: null,
      database: null,
      email: "Resend",
    });
  });
  it("keeps an equals sign inside a value", () => {
    expect(parseProcessors("hosting=A=B").hosting).toBe("A=B");
  });
});
