// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CLOSED_ONLINE_COPY } from "@/lib/copy/tenant-closed";
import { ClosedNotice } from "./ClosedNotice";

describe("ClosedNotice", () => {
  it("says the restaurant is closed online and shows its phone as a tel link", () => {
    render(<ClosedNotice phone="+40 21 555 0100" />);
    const notice = screen.getByTestId("closed-notice");
    expect(notice.textContent).toContain(
      "The restaurant is temporarily closed online. Contact it directly: +40 21 555 0100.",
    );
    expect(screen.getByRole("link", { name: "+40 21 555 0100" }).getAttribute("href")).toBe(
      "tel:+40215550100",
    );
  });

  it("ends at 'directly.' without a phone", () => {
    render(<ClosedNotice phone={null} />);
    const text = screen.getByTestId("closed-notice").textContent ?? "";
    expect(text).toContain("The restaurant is temporarily closed online. Contact it directly.");
    expect(text).not.toContain("directly:");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("keeps the copy helper in step with the component", () => {
    expect(CLOSED_ONLINE_COPY.text("123")).toBe(
      "The restaurant is temporarily closed online. Contact it directly: 123.",
    );
    expect(CLOSED_ONLINE_COPY.text(null)).toBe(
      "The restaurant is temporarily closed online. Contact it directly.",
    );
  });
});
