import { describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  updateProfile: vi.fn(async () => "a"),
  updateMoneyDisplay: vi.fn(async () => "b"),
  replaceHours: vi.fn(async () => "c"),
}));
vi.mock("@/lib/manage/settings", () => m);

import * as actions from "./actions";

describe("settings Server Actions delegate to lib/manage/settings with the slug and the input", () => {
  it.each([
    ["updateProfileAction", "updateProfile"],
    ["updateMoneyDisplayAction", "updateMoneyDisplay"],
    ["replaceHoursAction", "replaceHours"],
  ] as const)("%s -> %s", async (action, fn) => {
    const input = { x: 1 };
    await (actions[action] as (s: string, i: unknown) => Promise<unknown>)("bistro", input);
    expect(m[fn]).toHaveBeenCalledWith("bistro", input);
  });
});
