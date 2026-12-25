// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { describe, expect, it } from "vitest";

/**
 * Every public `loading.tsx` (found by glob, so a new route is covered without editing a list) is one loading
 * region: `aria-busy="true"`, one `role="status"` label, and a skeleton whose shapes are hidden (spec 014 AC 6,
 * 14). The pages have no outer Suspense, so each of these is the route's one placeholder.
 */
const files = import.meta.glob<{ default: ComponentType }>("./**/loading.tsx", { eager: true });

describe("public loading.tsx", () => {
  // The home page, the menu and the item page have no loading.tsx on purpose: they are cached and prerendered, and a
  // Suspense boundary around them would stream their content behind a script (blank with JavaScript off).
  it("covers the four dynamic public routes", () => {
    expect(Object.keys(files).sort()).toEqual([
      "./book/[token]/loading.tsx",
      "./book/loading.tsx",
      "./queue/[token]/loading.tsx",
      "./queue/loading.tsx",
    ]);
  });

  it.each(Object.entries(files))(
    "%s renders one busy region with one status label",
    (_path, mod) => {
      const Loading = mod.default;
      const { container } = render(<Loading />);
      expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(1);
      expect(screen.getAllByRole("status")).toHaveLength(1);
      expect(screen.getByRole("status").textContent).toMatch(/^Loading .+…$/);
      expect(container.querySelectorAll("main")).toHaveLength(1);
      // no raw hand-drawn pulse: shapes come from the Skeleton primitives
      expect(container.innerHTML).not.toContain("animate-pulse");
      expect(container.querySelectorAll('[data-testid="skeleton"]')).toHaveLength(1);
    },
  );
});
