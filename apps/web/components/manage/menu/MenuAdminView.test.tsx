// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MONEY_FORMAT, type MenuItem } from "@repo/shared";
import type { MenuAdminPageData } from "@/lib/manage/menu";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const a = vi.hoisted(() => ({
  upsertCategory: vi.fn(),
  moveCategory: vi.fn(),
  deleteCategory: vi.fn(),
  upsertItem: vi.fn(),
  setItemFeatured: vi.fn(),
  moveItem: vi.fn(),
  deleteItem: vi.fn(),
}));
vi.mock("@/app/r/[tenant]/manage/menu/actions", () => ({
  upsertCategoryAction: a.upsertCategory,
  moveCategoryAction: a.moveCategory,
  deleteCategoryAction: a.deleteCategory,
  upsertItemAction: a.upsertItem,
  setItemFeaturedAction: a.setItemFeatured,
  moveItemAction: a.moveItem,
  deleteItemAction: a.deleteItem,
}));

import { MenuAdminView } from "./MenuAdminView";

const TABS = { products: "/r/bistro/manage/menu", publicPage: "/r/bistro/manage/menu/public" };
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const item = (n: number, category: number, over: Partial<MenuItem> = {}): MenuItem => ({
  id: id(n),
  tenant_id: id(99),
  category_id: id(category),
  name: `Item ${n}`,
  description: null,
  price_minor: 1400 + n,
  currency: "RON",
  available: true,
  sort_order: n,
  allergens: [],
  dietary: [],
  featured: false,
  archived_at: null,
  created_at: "2027-01-01T00:00:00Z",
  updated_at: "2027-01-01T00:00:00Z",
  ...over,
});

function data(over: Partial<MenuAdminPageData> = {}): MenuAdminPageData {
  const items = [
    item(1, 1, { name: "Burrata", description: "Tomatoes", featured: true }),
    item(2, 1, { name: "Tartar", available: false }),
    item(3, 2, { name: "Lemonade" }),
  ];
  return {
    tenant: { id: id(99), slug: "bistro" },
    viewerRole: "manager",
    format: DEFAULT_MONEY_FORMAT,
    categories: [
      {
        id: id(1),
        tenant_id: id(99),
        name: "Starters",
        sort_order: 0,
        station: "kitchen",
        created_at: "",
        updated_at: "",
        item_count: 2,
      },
      {
        id: id(2),
        tenant_id: id(99),
        name: "Drinks",
        sort_order: 1,
        station: "bar",
        created_at: "",
        updated_at: "",
        item_count: 1,
      },
      {
        id: id(3),
        tenant_id: id(99),
        name: "Desserts",
        sort_order: 2,
        station: "kitchen",
        created_at: "",
        updated_at: "",
        item_count: 0,
      },
    ],
    items,
    total: items.length,
    ...over,
  };
}
const row = (name: string) => screen.getByText(name).closest("li") as HTMLElement;

describe("MenuAdminView list", () => {
  it("shows tabs with counts, prices in the tenant format and availability as words", () => {
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    expect(screen.getByRole("button", { name: "All 3" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Starters 2" })).toBeTruthy();
    expect(row("Burrata").textContent?.replace(/\u00a0/g, " ")).toContain("14,01 lei");
    expect(within(row("Burrata")).getByText("Available")).toBeTruthy();
    expect(within(row("Tartar")).getByText("Unavailable today")).toBeTruthy();
    expect(screen.getByText("3 items")).toBeTruthy();
  });

  it("filters by category and by search, and says when nothing matches", () => {
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    fireEvent.click(screen.getByRole("button", { name: "Drinks 1" }));
    expect(screen.queryByText("Burrata")).toBeNull();
    expect(screen.getByText("Lemonade")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "All 3" }));
    fireEvent.change(screen.getByLabelText("Search by name"), { target: { value: "tart" } });
    expect(screen.getByText("Tartar")).toBeTruthy();
    expect(screen.queryByText("Burrata")).toBeNull();
    fireEvent.change(screen.getByLabelText("Search by name"), { target: { value: "zzz" } });
    expect(screen.getByText("No item matches your search.")).toBeTruthy();
  });

  it("has empty states for no categories and for an empty category", () => {
    const { unmount } = render(
      <MenuAdminView data={data({ categories: [], items: [], total: 0 })} tabHrefs={TABS} />,
    );
    expect(screen.getByText(/No categories yet/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "New item" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    unmount();
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    fireEvent.click(screen.getByRole("button", { name: "Desserts 0" }));
    expect(screen.getByText("No items here yet.")).toBeTruthy();
  });

  it("marks a recommended item with a text-labelled, pressed toggle", () => {
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    const on = within(row("Burrata")).getByRole("button", { name: "Recommended: Burrata" });
    expect(on.getAttribute("aria-pressed")).toBe("true");
    expect(on.textContent).toBe("Recommended");
    const off = within(row("Tartar")).getByRole("button", { name: "Recommended: Tartar" });
    expect(off.getAttribute("aria-pressed")).toBe("false");
    expect(off.textContent).toBe("Recommend");
  });

  it("toggles the star with the item id and the new value only", async () => {
    a.setItemFeatured.mockResolvedValue({ ok: true, data: item(2, 1, { featured: true }) });
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    fireEvent.click(within(row("Tartar")).getByRole("button", { name: "Recommended: Tartar" }));
    await waitFor(() => expect(a.setItemFeatured).toHaveBeenCalled());
    expect(a.setItemFeatured.mock.calls[0]![1]).toEqual({ item_id: id(2), featured: true });
    expect(a.upsertItem).not.toHaveBeenCalled();
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
});

describe("MenuAdminView reorder", () => {
  it("moves a category with the up and down buttons and disables them at the ends", async () => {
    a.moveCategory.mockResolvedValue({ ok: true, data: [] });
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    fireEvent.click(screen.getByRole("button", { name: "Starters 2" }));
    expect(
      (screen.getByRole("button", { name: "Move Starters up" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Move Starters down" }));
    await waitFor(() =>
      expect(a.moveCategory).toHaveBeenCalledWith("bistro", { category_id: id(1), to_index: 1 }),
    );
  });

  it("moves a category by dragging, with one action call and the new position announced", async () => {
    a.moveCategory.mockResolvedValue({ ok: true, data: [] });
    HTMLElement.prototype.setPointerCapture = vi.fn();
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    const handles = data().categories.map((c) =>
      document.querySelector<HTMLElement>(`[data-drag-handle="${c.id}"]`)!,
    );
    handles.forEach((h, i) => {
      h.parentElement!.getBoundingClientRect = () =>
        ({ left: i * 100, right: i * 100 + 90, top: 0, bottom: 44 }) as DOMRect;
    });
    const at = (x: number) => ({
      clientX: x,
      clientY: 20,
      pointerId: 1,
      pointerType: "touch",
      button: 0,
    });
    fireEvent.pointerDown(handles[0]!, at(10));
    fireEvent.pointerMove(handles[0]!, at(250));
    fireEvent.pointerUp(handles[0]!, at(250));
    await waitFor(() => expect(a.moveCategory).toHaveBeenCalledTimes(1));
    expect(a.moveCategory).toHaveBeenCalledWith("bistro", { category_id: id(1), to_index: 2 });
    expect(await screen.findByText("Starters moved to position 3 of 3.")).toBeTruthy();
  });

  it("offers item order only inside one category", async () => {
    a.moveItem.mockResolvedValue({ ok: true, data: [] });
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    expect(screen.queryByRole("button", { name: "Move Tartar up" })).toBeNull();
    expect(screen.getByText("Choose one category to change the order of its items.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Starters 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Move Tartar up" }));
    await waitFor(() =>
      expect(a.moveItem).toHaveBeenCalledWith("bistro", { item_id: id(2), to_index: 0 }),
    );
  });
});

describe("MenuAdminView focus after a move", () => {
  it("moves focus to the other button when the pressed one becomes disabled", async () => {
    a.moveCategory.mockResolvedValue({ ok: true, data: [] });
    const first = data();
    const { rerender } = render(<MenuAdminView data={first} tabHrefs={TABS} />);
    fireEvent.click(screen.getByRole("button", { name: "Drinks 1" }));
    const up = screen.getByRole("button", { name: "Move Drinks up" });
    up.focus();
    fireEvent.click(up);
    await waitFor(() => expect(a.moveCategory).toHaveBeenCalled());
    // The server put Drinks first: its up button is now disabled.
    const [starters, drinks, desserts] = first.categories;
    rerender(
      <MenuAdminView
        data={{ ...first, categories: [drinks!, starters!, desserts!] }}
        tabHrefs={TABS}
      />,
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move Drinks down" })),
    );
  });
});

describe("MenuAdminView item form field errors", () => {
  it("marks the field the server names and focuses it", async () => {
    a.upsertItem.mockResolvedValue({ ok: false, error: "invalid_input", detail: "description" });
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    fireEvent.click(screen.getByRole("button", { name: "New item" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: "Soup" } });
    fireEvent.change(within(dialog).getByLabelText(/^Price/), { target: { value: "5" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save item" }));
    const description = within(dialog).getByLabelText("Description");
    await waitFor(() => expect(description.getAttribute("aria-invalid")).toBe("true"));
    expect(within(dialog).getByText(/Up to 1000 characters/)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(description));
  });
});

describe("MenuAdminView item form", () => {
  function openNew() {
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    fireEvent.click(screen.getByRole("button", { name: "New item" }));
    return screen.getByRole("dialog");
  }

  it("parses the price in the tenant format into minor units and creates the item", async () => {
    a.upsertItem.mockResolvedValue({ ok: true, data: item(9, 1, { name: "Soup" }) });
    const dialog = openNew();
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: "Soup" } });
    fireEvent.change(within(dialog).getByLabelText(/^Price/), { target: { value: "1.234,50" } });
    fireEvent.click(within(dialog).getByLabelText("Vegan"));
    fireEvent.click(within(dialog).getByLabelText("Milk"));
    fireEvent.click(within(dialog).getByLabelText("Recommended"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save item" }));
    await waitFor(() => expect(a.upsertItem).toHaveBeenCalled());
    expect(a.upsertItem.mock.calls[0]![1]).toMatchObject({
      item_id: null,
      category_id: id(1),
      name: "Soup",
      price_minor: 123450,
      allergens: ["milk"],
      dietary: ["vegan"],
      available: true,
      featured: true,
    });
    expect(await screen.findByText(/Soup added/)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("refuses a bad price, a missing name and a price over the maximum before calling the server", () => {
    const dialog = openNew();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save item" }));
    expect(within(dialog).getByText("Type a name.")).toBeTruthy();
    expect(within(dialog).getByText("Type a price like 14,00.")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: "X" } });
    fireEvent.change(within(dialog).getByLabelText(/^Price/), { target: { value: "14,5,0" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save item" }));
    expect(within(dialog).getByText("Type a price like 14,00.")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/^Price/), {
      target: { value: "1.000.000,01" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save item" }));
    expect(within(dialog).getByText("The highest price is 1.000.000,00.")).toBeTruthy();
    expect(a.upsertItem).not.toHaveBeenCalled();
  });

  it("starts an edit from the stored price typed the way the restaurant types it", () => {
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit Burrata" }));
    const dialog = screen.getByRole("dialog");
    expect((within(dialog).getByLabelText(/^Price/) as HTMLInputElement).value).toBe("14,01");
    expect((within(dialog).getByLabelText("Recommended") as HTMLInputElement).checked).toBe(true);
  });

  it("shows a server failure inside the dialog and keeps it open", async () => {
    a.upsertItem.mockResolvedValue({ ok: false, error: "unavailable" });
    const dialog = openNew();
    fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: "Soup" } });
    fireEvent.change(within(dialog).getByLabelText(/^Price/), { target: { value: "5" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save item" }));
    await waitFor(() =>
      expect(within(dialog).getByRole("status").textContent).toContain("We could not save"),
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("MenuAdminView delete", () => {
  function startDelete(name: string) {
    fireEvent.click(screen.getByRole("button", { name: `Edit ${name}` }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Delete item" }),
    );
    return screen.getByRole("dialog");
  }

  it("says Deleted when the item had no history", async () => {
    a.deleteItem.mockResolvedValue({ ok: true, data: "deleted" });
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    const dialog = startDelete("Tartar");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(a.deleteItem).toHaveBeenCalledWith("bistro", { item_id: id(2) }));
    expect(await screen.findByText(/Deleted: Tartar/)).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
  });

  it("says Archived (it was ordered before) when the item had history", async () => {
    a.deleteItem.mockResolvedValue({ ok: true, data: "archived" });
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    const dialog = startDelete("Tartar");
    expect(dialog.textContent).toContain("archived instead");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Archived \(it was ordered before\): Tartar/)).toBeTruthy();
  });

  it("keeps the dialog open with the reason when the delete fails", async () => {
    a.deleteItem.mockResolvedValue({ ok: false, error: "not_found" });
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    const dialog = startDelete("Tartar");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(within(dialog).getByRole("status").textContent).toContain("no longer exists"),
    );
  });

  it("explains category_not_empty", async () => {
    a.deleteCategory.mockResolvedValue({ ok: false, error: "category_not_empty" });
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    fireEvent.click(screen.getByRole("button", { name: "Starters 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(within(dialog).getByRole("status").textContent).toContain(
        "Move or delete its items first.",
      ),
    );
  });

  it("deletes an empty category", async () => {
    a.deleteCategory.mockResolvedValue({ ok: true, data: id(3) });
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    fireEvent.click(screen.getByRole("button", { name: "Desserts 0" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(a.deleteCategory).toHaveBeenCalledWith("bistro", { category_id: id(3) }),
    );
    expect(await screen.findByText(/Category Desserts deleted/)).toBeTruthy();
  });
});

describe("MenuAdminView category form", () => {
  it("creates a category with a station", async () => {
    a.upsertCategory.mockResolvedValue({ ok: true, data: { name: "Wines" } });
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    fireEvent.click(screen.getByRole("button", { name: "New category" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Category name/), {
      target: { value: "Wines" },
    });
    fireEvent.change(within(dialog).getByLabelText("Prepared at"), { target: { value: "bar" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(a.upsertCategory).toHaveBeenCalledWith("bistro", {
        category_id: null,
        name: "Wines",
        station: "bar",
      }),
    );
    expect(await screen.findByText(/Category Wines saved/)).toBeTruthy();
  });

  it("renames a category and requires a name", async () => {
    a.upsertCategory.mockResolvedValue({ ok: true, data: { name: "Starter" } });
    render(<MenuAdminView data={data()} tabHrefs={TABS} />);
    fireEvent.click(screen.getByRole("button", { name: "Starters 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit category" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Category name/), { target: { value: " " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Type a name.")).toBeTruthy();
    expect(a.upsertCategory).not.toHaveBeenCalled();
  });
});
