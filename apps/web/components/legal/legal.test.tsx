// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { privacyDocument, termsDocument } from "@/lib/copy/legal";
import { readLegalConfig } from "@/lib/legal/config";
import { ConsentLine } from "./ConsentLine";
import { LegalFooter } from "./LegalFooter";
import { LegalPage } from "./LegalPage";

afterEach(() => vi.unstubAllEnvs());

describe("ConsentLine", () => {
  it("is the AC 24 sentence with plain links to the platform host, no checkbox", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://platform.example");
    render(<ConsentLine />);
    const line = screen.getByTestId("consent-line");
    expect(line.textContent).toContain(
      "We use your details only for this visit and erase them within 24 hours after it.",
    );
    const privacy = within(line).getByRole("link", { name: /^Privacy/ });
    const terms = within(line).getByRole("link", { name: /^Terms/ });
    expect(privacy.getAttribute("href")).toBe("https://platform.example/privacy");
    expect(terms.getAttribute("href")).toBe("https://platform.example/terms");
    expect(privacy.getAttribute("rel")).toContain("noopener");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("LegalFooter", () => {
  it("links the privacy and terms pages on the platform host", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://platform.example");
    render(<LegalFooter />);
    const nav = screen.getByRole("navigation", { name: "Legal" });
    expect(within(nav).getByRole("link", { name: "Privacy" }).getAttribute("href")).toBe(
      "https://platform.example/privacy",
    );
    expect(within(nav).getByRole("link", { name: "Terms" }).getAttribute("href")).toBe(
      "https://platform.example/terms",
    );
  });
});

describe("LegalPage", () => {
  const other = { href: "/terms", label: "Terms" };

  it("renders a heading per section, an in-page contents list and the last-updated date", () => {
    const doc = privacyDocument(readLegalConfig({}));
    render(<LegalPage doc={doc} other={other} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Privacy");
    for (const s of doc.sections) {
      expect(screen.getByRole("heading", { level: 2, name: s.heading })).toBeTruthy();
      expect(
        within(screen.getByRole("navigation", { name: "On this page" }))
          .getByRole("link", { name: s.heading })
          .getAttribute("href"),
      ).toBe(`#${s.id}`);
    }
    expect(screen.getByText(/^Last updated: /)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Terms" }).getAttribute("href")).toBe("/terms");
  });
});

describe("the privacy text (spec 007 AC 22)", () => {
  const text = (cfg = readLegalConfig({})) =>
    JSON.stringify(privacyDocument(cfg)).replace(/\\"/g, '"');

  it("makes the one 24-hour promise, names ANSPDCP, and says there is no cookie banner", () => {
    const t = text();
    expect(t).toContain("within 24 hours after your visit");
    expect(t).toContain("ANSPDCP");
    expect(t).toContain("no cookie banner");
    expect(t).not.toContain("48 hours");
  });

  it("has the sections the spec asks for", () => {
    const headings = privacyDocument(readLegalConfig({})).sections.map((s) => s.heading);
    expect(headings).toEqual(
      expect.arrayContaining(["Who processes it", "Your rights", "How long it is kept"]),
    );
  });

  it("falls back to 'the platform operator' and roles, and leaves out the contact line", () => {
    const t = text();
    expect(t).toContain("the platform operator");
    expect(t).toContain("our hosting provider");
    expect(t).toContain("our database provider");
    expect(t).toContain("our email provider");
    expect(t).not.toContain("Privacy contact");
  });

  it("names the operator, the contact and the providers when they are set", () => {
    const t = text(
      readLegalConfig({
        LEGAL_OPERATOR_NAME: "Acme SRL",
        LEGAL_CONTACT_EMAIL: "privacy@acme.example",
        LEGAL_PROCESSORS: "hosting=Vercel;database=Supabase;email=Resend",
      }),
    );
    expect(t).toContain("run by Acme SRL");
    expect(t).toContain("Privacy contact: privacy@acme.example");
    expect(t).toContain("Hosting: Vercel.");
    expect(t).toContain("Database: Supabase.");
    expect(t).toContain("Email: Resend,");
    expect(t).not.toContain("the platform operator");
  });
});

describe("the terms text (spec 007 AC 23)", () => {
  it("covers the platform, the agreement, acceptable use, the demo, as is and the operator", () => {
    const t = JSON.stringify(termsDocument(readLegalConfig({})));
    for (const part of [
      "agreement between you and the restaurant",
      "by script or bot",
      "fictional",
      "reset every night",
      "as is",
      "does not take payments",
      "the platform operator",
    ]) {
      expect(t).toContain(part);
    }
  });
});
