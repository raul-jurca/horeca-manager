// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tenantRow } from "./fixtures";

const setTenantCurrency = vi.fn();
const refresh = vi.fn();
vi.mock("@/app/admin/actions", () => ({ setTenantCurrency: (i: unknown) => setTenantCurrency(i) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { CurrencyForm } from "./CurrencyForm";

const NBSP = "\u00a0";
const tenant = tenantRow();

function type(value: string) {
  fireEvent.change(screen.getByLabelText(/Currency code/), { target: { value } });
}
const save = () => screen.getByRole("button", { name: /Save currency|Saving/ });

const keepSpaces = (text: string) => text;

describe("CurrencyForm", () => {
  beforeEach(() => {
    setTenantCurrency.mockReset();
    refresh.mockReset();
  });

  it("shows the warning and starts with the save button off", () => {
    render(<CurrencyForm tenant={tenant} />);
    expect(screen.getByText(/relabels the menu without converting prices/)).toBeTruthy();
    expect(screen.getByText(/refused while an order is open/)).toBeTruthy();
    expect((save() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("offers ISO codes in a datalist", () => {
    const { container } = render(<CurrencyForm tenant={tenant} />);
    const options = [...container.querySelectorAll("datalist option")].map((o) =>
      o.getAttribute("value"),
    );
    expect(options).toContain("EUR");
    expect(options).toContain("JPY");
    expect(screen.getByLabelText(/Currency code/).getAttribute("list")).toBe(
      container.querySelector("datalist")?.id,
    );
  });

  it("previews 0, 12,50 and 1 234 567,89 in the new currency with the current format", () => {
    render(<CurrencyForm tenant={tenant} />);
    type("eur");
    expect(screen.getByText(`0,00${NBSP}EUR`, { normalizer: keepSpaces })).toBeTruthy();
    expect(screen.getByText(`12,50${NBSP}EUR`, { normalizer: keepSpaces })).toBeTruthy();
    expect(screen.getByText(`1.234.567,89${NBSP}EUR`, { normalizer: keepSpaces })).toBeTruthy();
    expect((save() as HTMLButtonElement).disabled).toBe(false);
  });

  it("previews a prefix format and a zero-decimal currency", () => {
    render(
      <CurrencyForm
        tenant={tenantRow({
          symbol_position: "prefix",
          symbol_space: false,
          decimal_separator: ".",
          thousands_separator: ",",
        })}
      />,
    );
    type("JPY");
    expect(screen.getByText("JPY13")).toBeTruthy();
    expect(screen.getByText("JPY1,234,568")).toBeTruthy();
  });

  it("rejects an unknown code with a message tied to the field", () => {
    render(<CurrencyForm tenant={tenant} />);
    type("ZZZ");
    const input = screen.getByLabelText(/Currency code/);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("alert").textContent).toContain("Choose a code from the list.");
    expect((save() as HTMLButtonElement).disabled).toBe(true);
  });

  it("does not allow saving the current currency", () => {
    render(<CurrencyForm tenant={tenant} />);
    type("RON");
    expect(screen.getByText("This is already the current currency.")).toBeTruthy();
    expect((save() as HTMLButtonElement).disabled).toBe(true);
  });

  it("saves, shows a status message and refreshes", async () => {
    setTenantCurrency.mockResolvedValue({
      ok: true,
      data: { ...tenant, currency: "EUR" },
    });
    render(<CurrencyForm tenant={tenant} />);
    type("EUR");
    fireEvent.click(save());
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("Currency changed to EUR."),
    );
    expect(setTenantCurrency).toHaveBeenCalledWith({ tenant_id: tenant.id, currency: "EUR" });
    expect(refresh).toHaveBeenCalled();
  });

  it("shows open_orders as an error with the Error prefix", async () => {
    setTenantCurrency.mockResolvedValue({ ok: false, error: "open_orders" });
    render(<CurrencyForm tenant={tenant} />);
    type("EUR");
    fireEvent.click(save());
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Error:");
    expect(alert.textContent).toContain("open orders");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("links to the password confirmation when the token has expired", async () => {
    setTenantCurrency.mockResolvedValue({ ok: false, error: "reauth_required" });
    render(<CurrencyForm tenant={tenant} />);
    type("EUR");
    fireEvent.click(save());
    const link = await screen.findByRole("link", { name: "Confirm your password" });
    expect(link.getAttribute("href")).toBe(
      `/admin/reauth?next=${encodeURIComponent(`/admin/tenants/${tenant.id}`)}`,
    );
  });

  it("shows a pending state while saving", async () => {
    let finish: (v: unknown) => void = () => {};
    setTenantCurrency.mockReturnValue(new Promise((r) => (finish = r)));
    render(<CurrencyForm tenant={tenant} />);
    type("EUR");
    fireEvent.click(save());
    await waitFor(() => expect(screen.getByRole("button", { name: "Saving…" })).toBeTruthy());
    expect((save() as HTMLButtonElement).disabled).toBe(true);
    finish({ ok: false, error: "unavailable" });
    await screen.findByRole("alert");
  });
});
