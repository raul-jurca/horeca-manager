// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TrackingQr } from "./TrackingQr";

describe("TrackingQr", () => {
  it("draws the link as an SVG image with a text alternative", async () => {
    render(<TrackingQr url="https://bistro.example.com/queue/abc" alt="QR for Ana" />);
    const img = await screen.findByRole("img", { name: "QR for Ana" });
    const src = img.getAttribute("src") ?? "";
    expect(src.startsWith("data:image/svg+xml;base64,")).toBe(true);
    const svg = atob(src.split(",")[1]!);
    expect(svg).toContain("<svg");
    // literal black on white, never a theme token
    expect(svg).toContain("#000000");
    expect(svg).toContain("#ffffff");
  });
});
