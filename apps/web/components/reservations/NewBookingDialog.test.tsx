// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ getFreeTablesAction: vi.fn(), getStaffAvailabilityAction: vi.fn() }));
vi.mock("@/app/r/[tenant]/pos/reservations/actions", () => ({
  getFreeTablesAction: m.getFreeTablesAction,
  getStaffAvailabilityAction: m.getStaffAvailabilityAction,
}));

import { NewBookingDialog } from "./NewBookingDialog";

const SLOT = "2026-12-26T18:00:00+00:00";

beforeEach(() => {
  vi.clearAllMocks();
  m.getStaffAvailabilityAction.mockResolvedValue({
    ok: true,
    data: [
      {
        starts_at: "2026-12-26T17:45:00+00:00",
        local_time: "19:45",
        available: false,
        reason: "full",
      },
      { starts_at: SLOT, local_time: "20:00", available: true, reason: null },
    ],
  });
  m.getFreeTablesAction.mockResolvedValue({
    ok: true,
    data: [{ table_id: "00000000-0000-4000-8000-0000000000a1", label: "T1", seats: 4 }],
  });
});

function setup(onSubmit = vi.fn().mockResolvedValue(null)) {
  render(
    <NewBookingDialog
      slug="bistro"
      window={{ min: "2026-12-25", max: "2027-01-08" }}
      onClose={() => {}}
      onSubmit={onSubmit}
    />,
  );
  return onSubmit;
}

describe("NewBookingDialog", () => {
  it("lists the times from the staff availability, a full one disabled with its reason in words", async () => {
    setup();
    const full = (await screen.findByRole("radio", { name: /19:45/ })) as HTMLInputElement;
    expect(full.disabled).toBe(true);
    expect(screen.getByText("Full")).toBeTruthy();
    expect(m.getStaffAvailabilityAction).toHaveBeenCalledWith(
      "bistro",
      expect.objectContaining({ day: "2026-12-25", party: 2 }),
    );
  });

  it("asks for the name, the phone and a time before anything is sent", async () => {
    const onSubmit = setup();
    await screen.findByRole("radio", { name: /20:00/ });
    fireEvent.click(screen.getByRole("button", { name: "Create booking" }));
    expect(screen.getByText("Enter the guest's name.")).toBeTruthy();
    expect(screen.getByText("Enter the guest's phone.")).toBeTruthy();
    expect(screen.getByText("Pick a time.")).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("requires an email when the guest is notified by email", async () => {
    const onSubmit = setup();
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("radio", { name: "Email" }));
    fireEvent.click(dialog.getByRole("button", { name: "Create booking" }));
    expect(screen.getByText("Enter an email, or notify by phone.")).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("sends the booking with the chosen time and no table when left on the smallest", async () => {
    const onSubmit = setup();
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(await dialog.findByRole("radio", { name: /20:00/ }));
    await dialog.findByRole("radio", { name: /Smallest free table/ });
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Marin" } });
    fireEvent.change(dialog.getByRole("textbox", { name: "Phone" }), {
      target: { value: "0721 000 111" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Create booking" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({
      starts_at: SLOT,
      party: 2,
      name: "Marin",
      phone: "0721 000 111",
      channel: "phone",
      table_id: null,
    });
  });

  it("shows the server's error and stays open", async () => {
    const onSubmit = setup(
      vi.fn().mockResolvedValue("That time was just taken. Pick another time."),
    );
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(await dialog.findByRole("radio", { name: /20:00/ }));
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Marin" } });
    fireEvent.change(dialog.getByRole("textbox", { name: "Phone" }), {
      target: { value: "0721000111" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Create booking" }));
    expect((await dialog.findByText(/just taken/)).textContent).toBeTruthy();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("clears the chosen time when the party changes (the times were counted for the old party)", async () => {
    const onSubmit = setup();
    const dialog = within(screen.getByRole("dialog"));
    const slot = (await dialog.findByRole("radio", { name: /20:00/ })) as HTMLInputElement;
    fireEvent.click(slot);
    expect(slot.checked).toBe(true);
    fireEvent.change(dialog.getByLabelText("Party size"), { target: { value: "5" } });
    const reloaded = (await waitFor(() => {
      expect(m.getStaffAvailabilityAction).toHaveBeenLastCalledWith(
        "bistro",
        expect.objectContaining({ party: 5 }),
      );
      return dialog.getByRole("radio", { name: /20:00/ });
    })) as HTMLInputElement;
    expect(reloaded.checked).toBe(false);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
