import { describe, expect, it } from "vitest";
import { shortName } from "./short-name";

describe("shortName", () => {
  it.each([
    ["Andrei Popa", "Andrei P."],
    ["Ana Maria Pop", "Ana P."],
    ["Andrei", "Andrei"],
    ["  Andrei   Popa  ", "Andrei P."],
    ["ana pop", "ana P."],
    ["Ioana Ștefan", "Ioana Ș."],
    ["Maria \t Ion", "Maria I."],
  ])("%j -> %j", (input, expected) => expect(shortName(input)).toBe(expected));

  it.each([null, undefined, "", "   "])("shows a dash for %j", (input) =>
    expect(shortName(input)).toBe("—"),
  );
});
