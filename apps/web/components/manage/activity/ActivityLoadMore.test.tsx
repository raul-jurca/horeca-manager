// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const status = vi.hoisted(() => ({ pending: false }));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    prefetch?: boolean;
  }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>
      {children}
    </a>
  ),
  useLinkStatus: () => ({ pending: status.pending }),
}));

import { ActivityLoadMore } from "./ActivityLoadMore";

afterEach(() => {
  cleanup();
  status.pending = false;
});

describe("ActivityLoadMore", () => {
  it("is a link to the next page, not prefetched, with no placeholder at rest", () => {
    render(<ActivityLoadMore href="/r/bistro/manage/activity?before=x" />);
    const link = screen.getByRole("link", { name: "Load 50 more" });
    expect(link.getAttribute("href")).toBe("/r/bistro/manage/activity?before=x");
    expect(link.getAttribute("data-prefetch")).toBe("false");
    expect(screen.queryByTestId("loading-region")).toBeNull();
  });

  it("shows three placeholder rows, without a header, in a loading region while the link is pending", () => {
    status.pending = true;
    render(<ActivityLoadMore href="/x" />);
    const region = screen.getByTestId("loading-region");
    expect(region.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("Loading more entries…");
    expect(region.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(region.querySelector("thead")).toBeNull();
    // The link stays, so the list above it is untouched.
    expect(screen.getByRole("link", { name: "Load 50 more" })).toBeTruthy();
  });
});
