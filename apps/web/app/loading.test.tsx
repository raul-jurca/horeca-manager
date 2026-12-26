// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { describe, expect, it } from "vitest";

/**
 * Spec 014 AC 22. The route list comes from a glob of every `app/**\/loading.tsx`, so a new route is covered without
 * editing a list. Each file must render one busy region (`aria-busy="true"`), one `role="status"` label
 * ("Loading <what>…") and skeleton shapes built from the Skeleton primitives (no hand-drawn `animate-pulse`).
 * Only the attributes are checked, not what a screen reader announces.
 */
const files = import.meta.glob<{ default: ComponentType }>("./**/loading.tsx", { eager: true });
const entries = Object.entries(files).sort(([a], [b]) => a.localeCompare(b));

describe("every app/**/loading.tsx", () => {
  it("finds the route files", () => {
    // A broken glob would pass every test below with nothing to test.
    expect(entries.length).toBeGreaterThan(20);
  });

  it.each(entries)("%s renders one busy region with one status label", (_path, mod) => {
    const Loading = mod.default;
    const { container } = render(<Loading />);
    expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(1);
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.getByRole("status").textContent).toMatch(/^Loading .+…$/);
    expect(container.querySelectorAll('[data-testid="skeleton"]')).toHaveLength(1);
    expect(container.innerHTML).not.toContain("animate-pulse");
    // the shapes are hidden from assistive technology; the one label is the announcement
    const shapes = container.querySelectorAll(
      '[data-testid="skeleton-line"], [data-testid="skeleton-block"], [data-testid="skeleton-circle"]',
    );
    expect(shapes.length).toBeGreaterThan(0);
    for (const shape of shapes) expect(shape.getAttribute("aria-hidden")).toBe("true");
  });

  // The home page, the menu and the item page are cached and prerendered. A loading.tsx above them would wrap their
  // content in a Suspense boundary and stream it behind a script, so with JavaScript off the page would be blank.
  it("leaves the cached public pages without a loading.tsx", () => {
    const cached = entries
      .map(([path]) => path)
      .filter((path) =>
        /^\.\/r\/\[tenant\]\/\(public\)\/(loading|menu\/loading|menu\/\[itemId\]\/loading)\.tsx$/.test(
          path,
        ),
      );
    expect(cached).toEqual([]);
  });
});
