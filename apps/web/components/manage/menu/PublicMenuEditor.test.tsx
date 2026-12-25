// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MONEY_FORMAT, type MenuItem, type PublicPageMenuAdminView } from "@repo/shared";
import type { PublicMenuAdminPageData } from "@/lib/manage/public-menu";

const refresh = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push }) }));
const publish = vi.hoisted(() => vi.fn());
vi.mock("@/app/r/[tenant]/manage/menu/actions", () => ({ publishPublicPageMenuAction: publish }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...r}>
      {children}
    </a>
  ),
}));

import { PublicMenuEditor } from "./PublicMenuEditor";

const TABS = { products: "/r/bistro/manage/menu", publicPage: "/r/bistro/manage/menu/public" };
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const NAMES = ["Burrata", "Tartar", "Piept de rață", "Carbonara", "Tiramisu", "Limonadă"];
const item = (n: number, over: Partial<MenuItem> = {}): MenuItem => ({
  id: id(n),
  tenant_id: id(99),
  category_id: id(n <= 2 ? 1 : n === 6 ? 3 : 2),
  name: NAMES[n - 1]!,
  description: `About ${NAMES[n - 1]}`,
  price_minor: 4000 + n * 100,
  currency: "RON",
  available: true,
  sort_order: n,
  allergens: [],
  dietary: [],
  featured: false,
  archived_at: null,
  created_at: "",
  updated_at: "",
  ...over,
});
const adminItem = (m: MenuItem) => ({
  id: m.id,
  name: m.name,
  description: m.description,
  price_minor: m.price_minor,
  currency: m.currency,
  allergens: m.allergens,
  dietary: m.dietary,
  featured: m.featured,
  available: m.available,
  category_id: m.category_id,
});
const cat = (n: number, name: string) => ({
  id: id(n),
  tenant_id: id(99),
  name,
  sort_order: n,
  station: "kitchen" as const,
  created_at: "",
  updated_at: "",
  item_count: 0,
});

function setup(
  picked: number[] = [1, 3],
  over: { shown?: boolean; title?: string | null; items?: MenuItem[] } = {},
) {
  const items = over.items ?? [1, 2, 3, 4, 5, 6].map((n) => item(n));
  const view: PublicPageMenuAdminView = {
    shown: over.shown ?? true,
    title: over.title === undefined ? "Ours" : over.title,
    updated_at: "2027-01-09T00:00:00Z",
    items: picked.map((n) => adminItem(items.find((i) => i.id === id(n))!)),
  };
  const data: PublicMenuAdminPageData = {
    tenant: { id: id(99), slug: "bistro" },
    viewerRole: "manager",
    format: DEFAULT_MONEY_FORMAT,
    categories: [cat(1, "Starters"), cat(2, "Mains"), cat(3, "Drinks")],
    items,
    total: items.length,
    view,
  };
  return render(<PublicMenuEditor data={data} publicHref="/r/bistro" tabHrefs={TABS} />);
}

const pickedList = () => screen.getByRole("region", { name: /on the public page/i });
const addList = () => screen.getByRole("region", { name: /add from the menu/i });
const pickedNames = () =>
  within(pickedList())
    .getAllByRole("listitem")
    .map((li) => NAMES.find((n) => li.textContent?.includes(n)));
const publishBtn = () => screen.getByRole("button", { name: /^publish/i });
const addBtn = (name: string) =>
  within(addList()).getByRole("button", { name: `Add to the page: ${name}` });

describe("PublicMenuEditor", () => {
  it("starts clean: published status, Publish and Discard off, counter and picked list", () => {
    setup();
    expect(screen.getByText("Published on the page")).toBeTruthy();
    expect((publishBtn() as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Discard" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("2 of 4")).toBeTruthy();
    expect(pickedNames()).toEqual(["Burrata", "Piept de rață"]);
  });

  it("a picked dish leaves the add list", () => {
    setup();
    expect(within(addList()).queryByText("Burrata")).toBeNull();
    expect(within(addList()).getByText("Tartar")).toBeTruthy();
  });

  it("search ignores accents and also matches the category", () => {
    setup([]);
    fireEvent.change(screen.getByLabelText("Search the menu"), { target: { value: "rata" } });
    expect(within(addList()).getByText("Piept de rață")).toBeTruthy();
    expect(within(addList()).queryByText("Tartar")).toBeNull();
    fireEvent.change(screen.getByLabelText("Search the menu"), { target: { value: "drinks" } });
    expect(within(addList()).getByText("Limonadă")).toBeTruthy();
  });

  it("shows the empty states with the spec copy", () => {
    setup([]);
    expect(screen.getByText("No dish picked. Add from the list below, at most four.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search the menu"), { target: { value: "zzz" } });
    expect(screen.getByText('No product matches "zzz".')).toBeTruthy();
    cleanup();
    setup([1], { items: [item(1)] });
    expect(screen.getByText("Every product is already on the page.")).toBeTruthy();
  });

  it("adding marks the draft, clears the search and counts", () => {
    setup([]);
    fireEvent.change(screen.getByLabelText("Search the menu"), { target: { value: "tira" } });
    fireEvent.click(addBtn("Tiramisu"));
    expect(pickedNames()).toEqual(["Tiramisu"]);
    expect(screen.getByText("1 of 4")).toBeTruthy();
    expect(screen.getByText("Unpublished changes")).toBeTruthy();
    expect((screen.getByLabelText("Search the menu") as HTMLInputElement).value).toBe("");
    expect((publishBtn() as HTMLButtonElement).disabled).toBe(false);
  });

  it("refuses a fifth dish in the UI", () => {
    setup([1, 2, 3, 4]);
    expect(screen.getByText("4 of 4")).toBeTruthy();
    expect(screen.getByText(/Four dishes are already on the page/)).toBeTruthy();
    expect((addBtn("Tiramisu") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(addBtn("Tiramisu"));
    expect(pickedNames()).toHaveLength(4);
  });

  it("unavailable dishes can be added and are labelled in both lists", () => {
    const items = [1, 2, 3, 4, 5, 6].map((n) => item(n, n === 4 ? { available: false } : {}));
    setup([5], { items });
    expect(within(addList()).getByText(/Mains · unavailable today/)).toBeTruthy();
    fireEvent.click(addBtn("Carbonara"));
    expect(
      within(pickedList()).getByText("Unavailable today. Not shown until it is back."),
    ).toBeTruthy();
  });

  it("the order buttons move a dish; the first can't go up and the last can't go down", () => {
    setup([1, 2, 3]);
    const up = (n: string) => within(pickedList()).getByRole("button", { name: `Move up: ${n}` });
    const down = (n: string) =>
      within(pickedList()).getByRole("button", { name: `Move down: ${n}` });
    expect((up("Burrata") as HTMLButtonElement).disabled).toBe(true);
    expect((down("Piept de rață") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(up("Piept de rață"));
    expect(pickedNames()).toEqual(["Burrata", "Piept de rață", "Tartar"]);
    fireEvent.click(down("Burrata"));
    expect(pickedNames()).toEqual(["Piept de rață", "Burrata", "Tartar"]);
  });

  it("Remove takes a dish out and puts it back in the add list", () => {
    setup([1, 2]);
    fireEvent.click(screen.getByRole("button", { name: "Remove from the page: Burrata" }));
    expect(pickedNames()).toEqual(["Tartar"]);
    expect(within(addList()).getByText("Burrata")).toBeTruthy();
  });

  it("Discard goes back to the last published state", () => {
    setup([1]);
    fireEvent.click(addBtn("Tartar"));
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.change(screen.getByLabelText("Section title"), { target: { value: "Changed" } });
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(pickedNames()).toEqual(["Burrata"]);
    expect((screen.getByLabelText("Section title") as HTMLInputElement).value).toBe("Ours");
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Published on the page")).toBeTruthy();
  });

  it("a blank title shows the default in the preview; the title field stops at 30", () => {
    setup([1], { title: null });
    const preview = screen.getByRole("region", { name: "Preview" });
    expect(within(preview).getByRole("heading", { name: "From the menu" })).toBeTruthy();
    expect(screen.getByLabelText("Section title").getAttribute("maxlength")).toBe("30");
    fireEvent.change(screen.getByLabelText("Section title"), { target: { value: "Our picks" } });
    expect(within(preview).getByRole("heading", { name: "Our picks" })).toBeTruthy();
  });

  it("the preview shows only dishes available today, in order, with prices in the tenant format", () => {
    const items = [1, 2, 3, 4, 5, 6].map((n) => item(n, n === 2 ? { available: false } : {}));
    setup([3, 2, 1], { items });
    const preview = screen.getByRole("region", { name: "Preview" });
    const cards = within(preview).getAllByRole("listitem");
    expect(cards.map((c) => c.textContent)).toEqual([
      expect.stringContaining("Piept de rață"),
      expect.stringContaining("Burrata"),
    ]);
    expect(cards[0]!.textContent).toContain("43,00\u00a0lei");
  });

  it("the preview explains why there is no section", () => {
    setup([1], { shown: false });
    const preview = () => screen.getByRole("region", { name: "Preview" });
    expect(within(preview()).getByText(/The section is hidden/)).toBeTruthy();
    fireEvent.click(screen.getByRole("switch"));
    expect(within(preview()).queryByText(/The section is hidden/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove from the page: Burrata" }));
    expect(within(preview()).getByText(/Pick at least one dish/)).toBeTruthy();
    cleanup();
    setup([2], { items: [1, 2, 3].map((n) => item(n, n === 2 ? { available: false } : {})) });
    expect(
      within(preview()).getByText(/unavailable today, so the section does not appear/),
    ).toBeTruthy();
  });

  it("a picked dish that vanishes after a refresh is neither shown nor sent", async () => {
    const all = [1, 2, 3, 4, 5, 6].map((n) => item(n));
    const props = (items: MenuItem[], picked: number[]) => ({
      data: {
        tenant: { id: id(99), slug: "bistro" },
        viewerRole: "manager" as const,
        format: DEFAULT_MONEY_FORMAT,
        categories: [cat(1, "Starters"), cat(2, "Mains"), cat(3, "Drinks")],
        items,
        total: items.length,
        view: {
          shown: true,
          title: "Ours",
          updated_at: "x",
          items: picked.map((n) => adminItem(all[n - 1]!)),
        },
      },
      publicHref: "/r/bistro",
    });
    const { rerender } = render(<PublicMenuEditor tabHrefs={TABS} {...props(all, [1, 2])} />);
    fireEvent.click(addBtn("Piept de rață"));
    rerender(
      <PublicMenuEditor
        tabHrefs={TABS}
        {...props(
          all.filter((i) => i.id !== id(2)),
          [1],
        )}
      />,
    );
    expect(screen.getByText("2 of 4")).toBeTruthy();
    publish.mockResolvedValue({ ok: false, error: "unavailable" });
    fireEvent.click(publishBtn());
    await waitFor(() => expect(publish).toHaveBeenCalled());
    expect(publish.mock.calls[0]![1].item_ids).toEqual([id(1), id(3)]);
  });

  describe("Publish", () => {
    it("sends one call with the draft, then is clean again", async () => {
      setup([1]);
      fireEvent.click(addBtn("Tartar"));
      fireEvent.change(screen.getByLabelText("Section title"), { target: { value: " New " } });
      publish.mockResolvedValue({
        ok: true,
        data: {
          shown: true,
          title: "New",
          updated_at: "x",
          items: [adminItem(item(1)), adminItem(item(2))],
        },
      });
      fireEvent.click(publishBtn());
      await waitFor(() => expect(screen.getByText("Published on the page")).toBeTruthy());
      expect(publish).toHaveBeenCalledTimes(1);
      expect(publish).toHaveBeenCalledWith("bistro", {
        shown: true,
        title: "New",
        item_ids: [id(1), id(2)],
      });
      expect(refresh).toHaveBeenCalled();
      expect(screen.getByText(/Published\. Guests see it now/)).toBeTruthy();
    });

    it("sends a blank title as null", async () => {
      setup([1]);
      publish.mockResolvedValue({ ok: false, error: "unavailable" });
      fireEvent.change(screen.getByLabelText("Section title"), { target: { value: "" } });
      fireEvent.click(publishBtn());
      await waitFor(() => expect(publish).toHaveBeenCalled());
      expect(publish.mock.calls[0]![1]).toMatchObject({ title: null });
    });

    it.each([
      ["too_many_public_items", /at most four dishes/],
      ["not_found", /no longer exists/],
      ["reauth_required", /Admin locked/],
      ["forbidden", /Only owners and managers/],
      ["unavailable", /We could not save/],
    ])("on %s keeps the draft and says why", async (error, text) => {
      setup([1]);
      publish.mockResolvedValue({ ok: false, error });
      fireEvent.click(addBtn("Tartar"));
      fireEvent.click(publishBtn());
      await waitFor(() => expect(screen.getByText(text)).toBeTruthy());
      expect(pickedNames()).toEqual(["Burrata", "Tartar"]);
      expect(screen.getByText("Unpublished changes")).toBeTruthy();
    });
  });

  describe("leaving with unpublished changes", () => {
    const outside = () => {
      const a = document.createElement("a");
      a.href = "/r/bistro/manage/settings";
      a.addEventListener("click", (e) => e.preventDefault()); // jsdom cannot navigate
      a.textContent = "Settings";
      document.body.append(a);
      return a;
    };

    it("does not ask when there are no changes", () => {
      setup();
      const a = outside();
      fireEvent.click(a);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(push).not.toHaveBeenCalled();
      a.remove();
    });

    it("asks on an in-app link, stays on Stay, goes on Leave", () => {
      setup([1]);
      fireEvent.click(addBtn("Tartar"));
      const a = outside();
      fireEvent.click(a);
      const dialog = screen.getByRole("dialog");
      expect(
        within(dialog).getByText("You have unpublished changes. Leave without publishing?"),
      ).toBeTruthy();
      fireEvent.click(within(dialog).getByRole("button", { name: "Stay" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(push).not.toHaveBeenCalled();
      fireEvent.click(a);
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Leave" }));
      expect(push).toHaveBeenCalledWith("/r/bistro/manage/settings");
      a.remove();
    });

    it("asks on the Products tab too, and sets beforeunload only while dirty", () => {
      setup([1]);
      const clean = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(clean);
      expect(clean.defaultPrevented).toBe(false);
      fireEvent.click(addBtn("Tartar"));
      const dirty = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(dirty);
      expect(dirty.defaultPrevented).toBe(true);
      fireEvent.click(screen.getByRole("link", { name: "Products" }));
      expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("lets a link that opens in a new tab through", () => {
      setup([1]);
      fireEvent.click(addBtn("Tartar"));
      const open = screen.getByRole("link", { name: /Open the page/ });
      fireEvent.click(open);
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });
});
