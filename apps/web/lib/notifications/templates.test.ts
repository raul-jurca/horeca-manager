import { describe, expect, it } from "vitest";
import { NOTIFICATION_TEMPLATES } from "@repo/shared";
import {
  NAME_MAX_IN_MESSAGE,
  NOTE_MAX_IN_MESSAGE,
  clean,
  escapeHtml,
  formatWhen,
  renderMessage,
  type RenderInput,
} from "./templates";

const base = (over: Partial<RenderInput> = {}): RenderInput => ({
  template: "reservation_confirmed",
  params: {},
  reservation: { starts_at: "2027-01-10T18:30:00Z", party: 4, name: "Ana", note: null },
  tenant: { name: "Bistro", phone: "+40211234567", timezone: "Europe/Bucharest" },
  link: null,
  privacyUrl: "https://x.test/privacy",
  ...over,
});

describe("renderMessage", () => {
  it("renders every template with the details, in the tenant's time zone", () => {
    for (const template of NOTIFICATION_TEMPLATES) {
      const m = renderMessage(base({ template, params: { change: "table" } }));
      expect(m.subject).toContain("Bistro");
      expect(m.text).toContain("4 guests");
      expect(m.text).toContain("20:30"); // 18:30Z is 20:30 in Bucharest (winter, +2)
      expect(m.text).toContain("+40211234567");
      expect(m.html).toContain("<body>");
    }
  });

  it("includes the link only when one is passed", () => {
    const link = "https://x.test/r/bistro/book/0123456789abcdef0123456789abcdef";
    const withLink = renderMessage(base({ link }));
    expect(withLink.text).toContain(link);
    expect(withLink.html).toContain(`href="${link}"`);
    const without = renderMessage(base());
    expect(without.text).not.toContain("/book/");
    // the privacy link is the only link of a message without the private one
    expect(without.html.match(/href="/g)).toHaveLength(1);
  });

  it("ends every template with the 24-hour promise and the privacy link (spec 007 AC 20)", () => {
    for (const template of NOTIFICATION_TEMPLATES) {
      const m = renderMessage(base({ template, params: { change: "table" } }));
      expect(
        m.text.endsWith(
          "Your contact details are erased automatically within 24 hours after your visit.\nPrivacy: https://x.test/privacy",
        ),
      ).toBe(true);
      expect(m.html).toContain(
        '<a href="https://x.test/privacy">https://x.test/privacy</a></p></body>',
      );
    }
  });

  it("keeps the privacy line after the private link and the phone", () => {
    const m = renderMessage(base({ link: "https://x.test/r/b/book/abc" }));
    expect(m.text.indexOf("https://x.test/r/b/book/abc")).toBeLessThan(m.text.indexOf("Privacy:"));
    expect(m.text.indexOf("Call us")).toBeLessThan(m.text.indexOf("Privacy:"));
  });

  it("escapes the name and the note in the HTML body", () => {
    const m = renderMessage(
      base({
        reservation: {
          starts_at: "2027-01-10T18:30:00Z",
          party: 2,
          name: `<script>alert("x")</script>`,
          note: `a & <b>"c"</b> 'd'`,
        },
      }),
    );
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<b>");
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.html).toContain("&amp;");
    expect(m.html).toContain("&quot;");
    expect(m.html).toContain("&#39;");
  });

  it("truncates a long name and note, and strips control characters", () => {
    const m = renderMessage(
      base({
        reservation: {
          starts_at: "2027-01-10T18:30:00Z",
          party: 2,
          name: "N".repeat(500),
          note: `line1\r\nBcc: evil@x.test\n${"z".repeat(500)}`,
        },
      }),
    );
    expect(m.text).toContain(`Name: ${"N".repeat(NAME_MAX_IN_MESSAGE - 1)}…`);
    expect(m.text).not.toContain("N".repeat(NAME_MAX_IN_MESSAGE + 1));
    expect(m.text).not.toContain("z".repeat(NOTE_MAX_IN_MESSAGE + 1));
    expect(m.text).not.toMatch(/Note: line1\r?\n/);
  });

  it("keeps newlines out of the subject", () => {
    const m = renderMessage(
      base({ tenant: { name: "Bistro\nBcc: x@y.z", phone: null, timezone: "Europe/Bucharest" } }),
    );
    expect(m.subject).not.toMatch(/[\r\n]/);
  });

  it("carries the decline and cancel reason, and the previous time of a change", () => {
    expect(
      renderMessage(base({ template: "reservation_declined", params: { reason: "We are full" } }))
        .text,
    ).toContain("Reason: We are full");
    expect(
      renderMessage(base({ template: "reservation_cancelled", params: { reason: "Closed <b>" } }))
        .html,
    ).toContain("Closed &lt;b&gt;");
    const changed = renderMessage(
      base({
        template: "reservation_changed",
        params: { change: "time", previous_starts_at: "2027-01-10T16:00:00Z" },
      }),
    );
    expect(changed.text).toContain("moved from");
    expect(changed.text).toContain("18:00");
  });

  it("works without a restaurant phone", () => {
    const m = renderMessage(base({ tenant: { name: "Bistro", phone: null, timezone: "UTC" } }));
    expect(m.text).not.toContain("Call us");
  });
});

describe("helpers", () => {
  it("escapeHtml escapes the five characters", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
  it("clean truncates by characters, not bytes", () => {
    expect(clean("ééééé", 3)).toBe("éé…");
    expect(clean("  a \t b ", 10)).toBe("a b");
  });
  it("formatWhen is empty for an invalid instant", () => {
    expect(formatWhen("nope", "UTC")).toBe("");
  });
});
