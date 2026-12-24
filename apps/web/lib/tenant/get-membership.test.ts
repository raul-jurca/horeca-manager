import { beforeEach, describe, expect, it, vi } from "vitest";

const { getUser, maybeSingle } = vi.hoisted(() => ({ getUser: vi.fn(), maybeSingle: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser },
    from: () => {
      const chain = { select: () => chain, eq: () => chain, maybeSingle };
      return chain;
    },
  }),
}));

import { getMembership } from "./get-membership";

const T = "11111111-1111-4111-8111-111111111111";
const user = { id: "55555555-5555-4555-8555-555555555555", email: "w@bistro.test" };

beforeEach(() => vi.clearAllMocks());

describe("getMembership", () => {
  it("returns user and role for a member", async () => {
    getUser.mockResolvedValue({ data: { user }, error: null });
    maybeSingle.mockResolvedValue({
      data: { role: "waiter", display_name: "Andrei Popa" },
      error: null,
    });
    await expect(getMembership(T)).resolves.toEqual({
      user,
      role: "waiter",
      displayName: "Andrei Popa",
    });
  });

  it("returns null when signed out", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(getMembership(T)).resolves.toBeNull();
    expect(maybeSingle).not.toHaveBeenCalled();
  });

  it("returns null when the token is invalid", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "jwt expired" } });
    await expect(getMembership(T)).resolves.toBeNull();
  });

  it("returns null for a user who is not a member", async () => {
    getUser.mockResolvedValue({ data: { user }, error: null });
    maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(getMembership(T)).resolves.toBeNull();
  });

  it("surfaces a database error instead of treating it as no membership", async () => {
    getUser.mockResolvedValue({ data: { user }, error: null });
    maybeSingle.mockResolvedValue({ data: null, error: { message: "boom" } });
    await expect(getMembership(T)).rejects.toThrow("boom");
  });

  it("rejects an unknown role value", async () => {
    getUser.mockResolvedValue({ data: { user }, error: null });
    maybeSingle.mockResolvedValue({ data: { role: "janitor", display_name: "X" }, error: null });
    await expect(getMembership(T)).rejects.toThrow();
  });
});
