// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ setDemoPlan: vi.fn() }));
vi.mock("@/app/r/[tenant]/plan-actions", () => ({ setDemoPlan: m.setDemoPlan }));

import { DemoBanner } from "@/components/DemoBanner";
import { DemoPlanSwitch } from "./DemoPlanSwitch";

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const select = () => screen.findByRole<HTMLSelectElement>("combobox", { name: "Demo plan" });

describe("DemoPlanSwitch", () => {
  it("renders nothing without the banner slot (public pages, real tenants)", () => {
    const { container } = render(<DemoPlanSwitch tenantSlug="bistro" currentPlan="full" />);
    expect(container.innerHTML).toBe("");
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("lists the three plans with the current one selected, inside the banner", async () => {
    render(
      <>
        <DemoBanner />
        <DemoPlanSwitch tenantSlug="bistro" currentPlan="service" />
      </>,
    );
    const el = await select();
    expect(el.value).toBe("service");
    expect([...el.options].map((o) => o.textContent)).toEqual(["Menu", "Service", "Full"]);
    expect(screen.getByRole("note").contains(el)).toBe(true);
  });

  it("calls the action with the slug and the chosen plan, and disables the select while pending", async () => {
    let finish!: (v: unknown) => void;
    m.setDemoPlan.mockReturnValue(new Promise((r) => (finish = r)));
    render(
      <>
        <DemoBanner />
        <DemoPlanSwitch tenantSlug="bistro" currentPlan="full" />
      </>,
    );
    const el = await select();
    fireEvent.change(el, { target: { value: "menu" } });
    expect(m.setDemoPlan).toHaveBeenCalledWith("bistro", "menu");
    await waitFor(() => expect(el.disabled).toBe(true));
    expect(screen.getByRole("status").textContent).toBe("Switching plan…");
    finish({ ok: true, data: { plan_code: "menu" } });
    await waitFor(() => expect(el.disabled).toBe(false));
    expect(screen.getByRole("status").textContent).toBe("Plan switched to Menu");
  });

  it("shows the rate-limit message in the live region and goes back to the current plan", async () => {
    m.setDemoPlan.mockResolvedValue({
      ok: false,
      error: { code: "demo_plan_rate_limited", message: "Wait a moment before switching again" },
    });
    render(
      <>
        <DemoBanner />
        <DemoPlanSwitch tenantSlug="bistro" currentPlan="full" />
      </>,
    );
    const el = await select();
    fireEvent.change(el, { target: { value: "menu" } });
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Error: Wait a moment before switching again",
      ),
    );
    expect(el.value).toBe("full");
  });

  it("follows a new server plan and keeps the announcement", async () => {
    m.setDemoPlan.mockResolvedValue({ ok: true, data: { plan_code: "menu" } });
    const ui = (plan: "full" | "menu") => (
      <>
        <DemoBanner />
        <DemoPlanSwitch tenantSlug="bistro" currentPlan={plan} />
      </>
    );
    const { rerender } = render(ui("full"));
    const el = await select();
    fireEvent.change(el, { target: { value: "menu" } });
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Plan switched to Menu"),
    );
    rerender(ui("menu"));
    expect(el.value).toBe("menu");
    expect(screen.getByRole("status").textContent).toBe("Plan switched to Menu");
  });

  it("shows an error and resets when the action throws", async () => {
    m.setDemoPlan.mockRejectedValue(new Error("network"));
    render(
      <>
        <DemoBanner />
        <DemoPlanSwitch tenantSlug="bistro" currentPlan="full" />
      </>,
    );
    const el = await select();
    fireEvent.change(el, { target: { value: "menu" } });
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Error: Could not switch the plan. Try again.",
      ),
    );
    expect(el.value).toBe("full");
  });
});
