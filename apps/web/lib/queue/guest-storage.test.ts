import { describe, expect, it } from "vitest";
import { clearStoredEntry, readStoredEntry, storageKey, storeEntry } from "./guest-storage";

const TOKEN = "00000000000000000000000000000b01";
const OTHER = "00000000000000000000000000000b02";

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe("guest storage", () => {
  it("keeps one entry per restaurant", () => {
    const s = memory();
    storeEntry("bistro", { token: TOKEN, push: true }, s);
    expect(readStoredEntry("bistro", s)).toEqual({ token: TOKEN, push: true });
    expect(readStoredEntry("other", s)).toBeNull();
  });
  it("ignores junk and a malformed token", () => {
    expect(readStoredEntry("a", memory({ [storageKey("a")]: "not json" }))).toBeNull();
    expect(readStoredEntry("a", memory({ [storageKey("a")]: '{"token":"x"}' }))).toBeNull();
    expect(readStoredEntry("a", memory({ [storageKey("a")]: "null" }))).toBeNull();
  });
  it("clears by token only when it is still the stored one", () => {
    const s = memory();
    storeEntry("a", { token: TOKEN, push: false }, s);
    clearStoredEntry("a", OTHER, s);
    expect(readStoredEntry("a", s)).not.toBeNull();
    clearStoredEntry("a", TOKEN, s);
    expect(readStoredEntry("a", s)).toBeNull();
  });
  it("survives a storage that throws, or no storage", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readStoredEntry("a", broken)).toBeNull();
    expect(() => storeEntry("a", { token: TOKEN, push: false }, broken)).not.toThrow();
    expect(() => clearStoredEntry("a", undefined, broken)).not.toThrow();
    expect(readStoredEntry("a", null)).toBeNull();
  });
});
