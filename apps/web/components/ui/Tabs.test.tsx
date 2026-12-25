// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LinkTabs } from "./LinkTabs";
import { Tabs } from "./Tabs";

afterEach(cleanup);

describe("LinkTabs", () => {
  const items = [
    { id: "today", label: "Today", href: "/stats" },
    { id: "week", label: "Week", href: "/stats?tab=week", suffix: <span>(Full plan)</span> },
  ];

  it("is a labelled nav of links with aria-current on the active one", () => {
    render(<LinkTabs label="Period" items={items} active="week" />);
    expect(screen.getByRole("navigation", { name: "Period" })).toBeTruthy();
    const week = screen.getByRole("link", { name: /Week/ });
    expect(week.getAttribute("aria-current")).toBe("page");
    expect(week.getAttribute("href")).toBe("/stats?tab=week");
    expect(screen.getByRole("link", { name: "Today" }).hasAttribute("aria-current")).toBe(false);
  });

  it("shows the suffix inside the link", () => {
    render(<LinkTabs label="Period" items={items} active="today" />);
    expect(screen.getByRole("link", { name: /Week/ }).textContent).toContain("(Full plan)");
  });
});

describe("Tabs", () => {
  const items = [
    { id: "a", label: "Alpha" },
    { id: "b", label: "Beta", suffix: <span>(Full plan)</span> },
    { id: "c", label: "Gamma", disabled: true },
    { id: "d", label: "Delta" },
  ];

  it("is a tablist with one selected tab and one tab stop", () => {
    render(<Tabs label="Letters" items={items} />);
    expect(screen.getByRole("tablist", { name: "Letters" })).toBeTruthy();
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(4);
    expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
    expect(tabs[1]!.getAttribute("aria-selected")).toBe("false");
    expect(tabs.map((t) => t.getAttribute("tabindex"))).toEqual(["0", "-1", "-1", "-1"]);
  });

  it("selects on click and reports it (uncontrolled)", () => {
    const onValueChange = vi.fn();
    render(<Tabs label="L" items={items} onValueChange={onValueChange} />);
    fireEvent.click(screen.getByRole("tab", { name: /Beta/ }));
    expect(onValueChange).toHaveBeenCalledWith("b");
    expect(screen.getByRole("tab", { name: /Beta/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("moves with the arrow keys, wraps, skips disabled, and supports Home and End", () => {
    render(<Tabs label="L" items={items} />);
    const list = screen.getByRole("tablist");
    const sel = () => screen.getByRole("tab", { selected: true }).textContent;
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(sel()).toContain("Beta");
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(sel()).toBe("Delta");
    expect(document.activeElement?.textContent).toBe("Delta");
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(sel()).toBe("Alpha");
    fireEvent.keyDown(list, { key: "ArrowLeft" });
    expect(sel()).toBe("Delta");
    fireEvent.keyDown(list, { key: "Home" });
    expect(sel()).toBe("Alpha");
    fireEvent.keyDown(list, { key: "End" });
    expect(sel()).toBe("Delta");
  });

  it("ignores other keys", () => {
    render(<Tabs label="L" items={items} />);
    fireEvent.keyDown(screen.getByRole("tablist"), { key: "a" });
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Alpha");
  });

  it("is controlled when `value` is given", () => {
    const onValueChange = vi.fn();
    render(<Tabs label="L" items={items} value="a" onValueChange={onValueChange} />);
    fireEvent.click(screen.getByRole("tab", { name: "Delta" }));
    expect(onValueChange).toHaveBeenCalledWith("d");
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Alpha");
  });

  it("starts on defaultValue and disables tabs", () => {
    render(<Tabs label="L" items={items} defaultValue="d" />);
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Delta");
    expect((screen.getByRole("tab", { name: "Gamma" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows the suffix", () => {
    render(<Tabs label="L" items={items} />);
    expect(screen.getByRole("tab", { name: /Beta/ }).textContent).toContain("(Full plan)");
  });

  it("wires the active panel to its tab", () => {
    render(<Tabs label="L" items={items} panels={{ a: <p>Panel A</p>, b: <p>Panel B</p> }} />);
    const panel = screen.getByRole("tabpanel");
    expect(panel.textContent).toBe("Panel A");
    const tab = screen.getByRole("tab", { selected: true });
    expect(panel.getAttribute("aria-labelledby")).toBe(tab.id);
    expect(tab.getAttribute("aria-controls")).toBe(panel.id);
    expect(screen.getAllByRole("tab").filter((t) => t.hasAttribute("aria-controls"))).toHaveLength(
      1,
    );
    fireEvent.click(screen.getByRole("tab", { name: /Beta/ }));
    expect(screen.getByRole("tabpanel").textContent).toBe("Panel B");
  });

  it("has no aria-controls and no panel without `panels`", () => {
    render(<Tabs label="L" items={items} />);
    expect(screen.queryByRole("tabpanel")).toBeNull();
    expect(screen.getAllByRole("tab")[0]!.hasAttribute("aria-controls")).toBe(false);
  });

  it("does not break when every tab is disabled", () => {
    render(<Tabs label="L" items={[{ id: "a", label: "A", disabled: true }]} />);
    fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowRight" });
    expect(screen.getByRole("tab").getAttribute("aria-selected")).toBe("false");
  });
});
