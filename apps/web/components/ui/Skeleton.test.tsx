// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { Skeleton } from "./Skeleton";

describe("Skeleton primitives", () => {
  it("are aria-hidden", () => {
    const { container } = render(
      <>
        <Skeleton.Line />
        <Skeleton.Block />
        <Skeleton.Circle />
      </>,
    );
    for (const id of ["skeleton-line", "skeleton-block", "skeleton-circle"]) {
      expect(container.querySelector(`[data-testid=${id}]`)?.getAttribute("aria-hidden")).toBe(
        "true",
      );
    }
  });

  it("pulse and use the skeleton token, never a raw colour", () => {
    const { container } = render(<Skeleton.Block />);
    const cls = container.firstElementChild!.className;
    expect(cls).toContain("skeleton-pulse");
    expect(cls).toContain("bg-skeleton");
    expect(cls).not.toMatch(/#|bg-(gray|slate|zinc|neutral|stone)/);
  });

  it("Line takes a percentage width and reserves the text line height", () => {
    const { container } = render(<Skeleton.Line width={40} text="heading" />);
    const line = container.firstElementChild as HTMLElement;
    expect(line.style.width).toBe("40%");
    expect(line.className).toContain("text-heading");
    expect(line.className).toContain("min-h-[1lh]");
  });

  it("Block takes a radius token and Circle a size", () => {
    const { container } = render(
      <>
        <Skeleton.Block radius="card" />
        <Skeleton.Circle size={32} />
      </>,
    );
    expect(container.children[0]!.className).toContain("rounded-card");
    const circle = container.children[1] as HTMLElement;
    expect(circle.style.width).toBe("32px");
    expect(circle.className).toContain("rounded-pill");
  });
});

describe("skeleton motion (globals.css)", () => {
  // jsdom does not run CSS animations, so the rules are checked in the source; the real
  // computed-style check is the Playwright test of spec 014 part 2.
  const css = readFileSync(resolve(process.cwd(), "app/globals.css"), "utf8");
  const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));

  it("pulses with the duration token and appears after the delay token, filled backwards", () => {
    expect(css).toMatch(/\.skeleton-pulse\s*{[^}]*var\(--hm-skeleton-duration\)[^}]*infinite/);
    expect(css).toMatch(/\.skeleton-appear\s*{[^}]*var\(--hm-skeleton-delay\) backwards/);
  });

  it("turns the pulse off under reduced motion", () => {
    expect(reduced).toMatch(/\.skeleton-pulse\s*{\s*animation: none/);
  });

  it("makes the appearance a step that still waits the delay under reduced motion", () => {
    expect(reduced).toMatch(
      /\.skeleton-appear\s*{[^}]*steps\(1, jump-end\) var\(--hm-skeleton-delay\) backwards/,
    );
  });

  it("hides by opacity only", () => {
    const block = css.slice(
      css.indexOf("@keyframes hm-skeleton-appear"),
      css.indexOf("Keyboard focus (design README)"),
    );
    expect(block).not.toMatch(/display:|visibility:/);
  });
});
