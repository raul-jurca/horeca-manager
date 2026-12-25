import { describe, expect, it } from "vitest";
import { PUSH_BODY_MAX, PUSH_TITLE_MAX, renderPushPayload } from "./push-payload";

const base = {
  template: "queue_called" as const,
  params: {},
  restaurant: "Bistro",
  url: "https://s.test/r/bistro/queue",
};

describe("renderPushPayload", () => {
  it("says the table is ready, with the table label when there is one", () => {
    expect(renderPushPayload({ ...base, params: { table_label: "12" } })).toEqual({
      title: "Your table at Bistro is ready",
      body: "Table 12. Please come in.",
      url: base.url,
    });
  });
  it("has a body without a table", () => {
    expect(renderPushPayload(base).body).toBe("Please come to the entrance.");
    expect(renderPushPayload({ ...base, params: { table_label: "  " } }).body).toBe(
      "Please come to the entrance.",
    );
    expect(renderPushPayload({ ...base, params: { table_label: 12 } }).body).toBe(
      "Please come to the entrance.",
    );
  });
  it("strips control characters and truncates untrusted text", () => {
    const p = renderPushPayload({
      ...base,
      restaurant: `Bi\u0000s\ntro ${"x".repeat(300)}`,
      params: { table_label: `A\r\nB${"y".repeat(100)}` },
    });
    expect(p.title).not.toMatch(/[\u0000-\u001f]/);
    expect(p.body).not.toMatch(/[\u0000-\u001f]/);
    expect(p.title.length).toBeLessThanOrEqual(PUSH_TITLE_MAX);
    expect(p.body.length).toBeLessThanOrEqual(PUSH_BODY_MAX);
    expect(p.title).toContain("Bi s tro");
  });
  it("never puts a phone or an id in the payload (only title, body, url)", () => {
    expect(Object.keys(renderPushPayload(base)).sort()).toEqual(["body", "title", "url"]);
  });
});
