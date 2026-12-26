import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  MANIFEST_COLORS,
  MANIFEST_ICONS,
  cutName,
  guestQueueManifest,
  staffManifest,
} from "./manifest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

describe("staffManifest", () => {
  it("names the app and starts at the POS on the path form", () => {
    const m = staffManifest({
      restaurantName: "Bistro Central",
      posHref: "/r/bistro/pos",
      baseHref: "/r/bistro",
    });
    expect(m).toMatchObject({
      id: "/r/bistro/pos",
      name: "Bistro Central · Staff",
      short_name: "Bistro Centr",
      start_url: "/r/bistro/pos",
      scope: "/r/bistro/",
      display: "standalone",
    });
  });

  it("is relative to the subdomain host", () => {
    const m = staffManifest({ restaurantName: "Bistro", posHref: "/pos", baseHref: "/" });
    expect(m.start_url).toBe("/pos");
    expect(m.scope).toBe("/");
    expect(m.short_name).toBe("Bistro");
  });

  it("takes both colours from the design tokens and lists the three icons", () => {
    const m = staffManifest({ restaurantName: "B", posHref: "/pos", baseHref: "/" });
    expect(m.theme_color).toBe(MANIFEST_COLORS.theme);
    expect(m.background_color).toBe(MANIFEST_COLORS.background);
    expect(m.theme_color).toMatch(/^#[0-9A-F]{6}$/i);
    expect(m.icons.map((i) => `${i.sizes} ${i.purpose}`)).toEqual([
      "192x192 any",
      "512x512 any",
      "512x512 maskable",
    ]);
  });

  it("points only at icons that exist in public/", () => {
    for (const icon of MANIFEST_ICONS) {
      expect(() => readFileSync(join(root, "public", icon.src))).not.toThrow();
    }
  });
});

describe("cutName", () => {
  it("cuts to 12 characters by code point and trims", () => {
    expect(cutName("  Barul Vechi si Frumos ", 12)).toBe("Barul Vechi");
    expect(cutName("Élodie's Crêperie Bar", 12)).toBe("Élodie's Crê");
    expect(cutName("😀".repeat(20), 12)).toBe("😀".repeat(12));
  });
});

describe("guestQueueManifest", () => {
  it("starts at the live page, whose scope is the queue path", () => {
    const m = guestQueueManifest({
      restaurantName: "Bistro",
      liveHref: "/r/bistro/queue/abc",
      queueHref: "/r/bistro/queue",
    });
    expect(m.start_url).toBe("/r/bistro/queue/abc");
    expect(m.scope).toBe("/r/bistro/queue/");
    expect(m.display).toBe("standalone");
    expect(m.name).toBe("Bistro · Queue");
  });
});
