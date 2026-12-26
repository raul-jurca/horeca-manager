// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { tenantRow } from "./fixtures";
import { TenantList } from "./TenantList";

const keepSpaces = (text: string) => text;

describe("TenantList", () => {
  it("shows an empty state", () => {
    render(<TenantList tenants={[]} />);
    expect(screen.getByText("No restaurants yet.")).toBeTruthy();
  });

  it("shows name, slug, timezone, plan, money format and a details link", () => {
    render(<TenantList tenants={[tenantRow()]} />);
    const card = screen.getByTestId("tenant-row-e2e-format");
    expect(within(card).getByRole("rowheader").textContent).toContain("E2E Format");
    expect(within(card).getByText("e2e-format")).toBeTruthy();
    expect(within(card).getByText("Europe/Bucharest")).toBeTruthy();
    expect(within(card).getByText("1.234,50\u00a0lei", { normalizer: keepSpaces })).toBeTruthy();
    const link = within(card).getByRole("link", { name: "Details, E2E Format" });
    expect(link.getAttribute("href")).toBe("/admin/tenants/10000000-0000-0000-0000-000000000093");
    expect(within(card).queryByText("Demo")).toBeNull();
  });

  it("labels demo restaurants with text", () => {
    render(<TenantList tenants={[tenantRow({ is_demo: true, name: "Bistro" })]} />);
    expect(screen.getByText("Demo")).toBeTruthy();
  });

  it("shows another money format as it is", () => {
    render(
      <TenantList
        tenants={[
          tenantRow({
            currency: "EUR",
            currency_symbol: "€",
            symbol_position: "prefix",
            decimal_separator: ".",
            thousands_separator: ",",
          }),
        ]}
      />,
    );
    expect(screen.getByText("€\u00a01,234.50", { normalizer: keepSpaces })).toBeTruthy();
  });

  it("shows the plan, owner state as text and the created date", () => {
    render(<TenantList tenants={[tenantRow({ plan_code: "menu", owner_state: "invite_open" })]} />);
    const card = screen.getByTestId("tenant-row-e2e-format");
    expect(within(card).getByText("Menu")).toBeTruthy();
    expect(within(card).getByText("Invite open")).toBeTruthy();
    expect(within(card).getByText("29 Dec 2026")).toBeTruthy();
  });

  it.each([
    ["has_owner", "Has owner"],
    ["invite_open", "Invite open"],
    ["no_owner", "No owner"],
  ] as const)("owner state %s reads %s", (owner_state, text) => {
    render(<TenantList tenants={[tenantRow({ owner_state })]} />);
    expect(screen.getByText(text)).toBeTruthy();
  });

  it("says so when a search finds nothing, with the search text", () => {
    render(<TenantList tenants={[]} search="zzz" />);
    expect(screen.getByText('No restaurants match "zzz".')).toBeTruthy();
  });
});
