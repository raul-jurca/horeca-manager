import { MAX_TIP_MINOR, type TenantMoneyFormat } from "@repo/shared";
import { parseMoneyInput } from "@/lib/format/money";
import { tipFromPercent } from "./bill";

/*
 * The tip control's value (spec 003 amendment 5). Pure: no framework imports. A percentage is computed
 * from the amount being paid, so it follows the amount after a refresh; Custom stays as typed.
 */

export type TipChoice = "none" | "five" | "ten" | "custom";

export const TIP_PERCENT: Record<Exclude<TipChoice, "none" | "custom">, number> = {
  five: 5,
  ten: 10,
};

export type TipResult =
  { ok: true; tipMinor: number } | { ok: false; reason: "invalid" | "too_high" };

/** The tip in minor units for a choice, or why the Custom text is refused (AC 1, 6, 7). */
export function resolveTip(
  choice: TipChoice,
  customText: string,
  amountMinor: number,
  format: Pick<TenantMoneyFormat, "decimal_separator" | "thousands_separator">,
  currency: string,
): TipResult {
  if (choice === "none") return { ok: true, tipMinor: 0 };
  if (choice === "five" || choice === "ten") {
    return { ok: true, tipMinor: tipFromPercent(Math.max(0, amountMinor), TIP_PERCENT[choice]) };
  }
  const parsed = parseMoneyInput(customText, format, currency);
  if (!parsed.ok) return { ok: false, reason: "invalid" };
  if (parsed.minor > MAX_TIP_MINOR) return { ok: false, reason: "too_high" };
  return { ok: true, tipMinor: parsed.minor };
}
