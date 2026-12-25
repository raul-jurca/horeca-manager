import { MANAGE_ERROR_CODES, PLAN_ERROR_CODES, TABLE_HOLDERS, idSchema } from "@repo/shared";
import type { TableHolder } from "@repo/shared";

/**
 * Why a `/manage/tables` action failed (spec 006 AC 14-20). Codes, not sentences; the editor maps them to copy. The
 * database `hint` is never shown and no database string is passed through unchecked: `detail` and `holder` are
 * allow-listed or parsed here.
 *
 * Guard (`requireManage`, feature `tables_admin`): `signed_out`, `forbidden`, `access_off`, `not_in_plan`,
 * `reauth_required`. Database:
 * - `invalid_input`: schema or database (22023). `detail` is the field when known (`name`, `label`, `seats`, ...,
 *   `version`).
 * - `label_taken`: another non-archived table has the label.
 * - `too_many_areas` / `too_many_tables` / `too_many_map_elements`: the fixed abuse caps (20, 100, 100 per area).
 * - `max_areas` (PL002): the plan's area limit ("Your plan allows N areas": the page knows N).
 * - `not_found` (MG010): unknown, foreign or archived row.
 * - `stale_version` (MG005): "Someone else changed this; reload".
 * - `map_conflict` (MG004): `detail` is `bounds` or `overlap`.
 * - `area_not_empty` (MG003): `detail` is `tables` or `map_elements`.
 * - `table_in_use` (MG006): `holder` is `{ kind, id }`; `kind` `seats` means lowering the seats would leave booking
 *   `id` without a table that fits. `holder` is absent when the database detail is not of that shape.
 * - `unavailable`: anything else (also a malformed answer).
 */
export const TABLES_ACTION_ERRORS = [
  "invalid_input",
  "signed_out",
  "forbidden",
  "access_off",
  "not_in_plan",
  "reauth_required",
  "label_taken",
  "too_many_areas",
  "too_many_tables",
  "too_many_map_elements",
  "max_areas",
  "not_found",
  "stale_version",
  "map_conflict",
  "area_not_empty",
  "table_in_use",
  "unavailable",
] as const;
export type TablesActionError = (typeof TABLES_ACTION_ERRORS)[number];

export type TableHolderRef = { kind: TableHolder; id: string };

export type TablesActionFailure = {
  ok: false;
  error: TablesActionError;
  /** `invalid_input`: the field. `map_conflict`: `bounds` | `overlap`. `area_not_empty`: `tables` | `map_elements`. */
  detail?: string;
  /** `table_in_use` only. */
  holder?: TableHolderRef;
};
export type TablesActionResult<T = undefined> = { ok: true; data: T } | TablesActionFailure;

/** The only field names the database (or a Zod issue) may put in `detail` of an `invalid_input`. */
export const TABLES_FIELDS = new Set([
  "name",
  "grid_width",
  "grid_height",
  "area_id",
  "table_id",
  "element_id",
  "label",
  "seats",
  "shape",
  "width",
  "height",
  "pos_x",
  "pos_y",
  "kind",
  "version",
  "to_index",
]);
const CONFLICTS = new Set(["bounds", "overlap"]);
const NOT_EMPTY = new Set(["tables", "map_elements"]);

/** The top-level field a Zod issue names, when it is a known field. */
export function fieldOfTablesIssue(issue: { path: PropertyKey[] } | undefined): string | undefined {
  const top = issue?.path[0];
  return typeof top === "string" && TABLES_FIELDS.has(top) ? top : undefined;
}

/** `order:<uuid>` -> `{ kind: "order", id }`; anything else (an unknown holder, a non-uuid) -> undefined. */
export function parseHolder(detail: string | null | undefined): TableHolderRef | undefined {
  if (!detail) return undefined;
  const at = detail.indexOf(":");
  if (at < 0) return undefined;
  const kind = detail.slice(0, at);
  if (!(TABLE_HOLDERS as readonly string[]).includes(kind)) return undefined;
  const id = idSchema.safeParse(detail.slice(at + 1));
  return id.success ? { kind: kind as TableHolder, id: id.data } : undefined;
}

/** A PostgREST error of a `manage_*` tables call -> the action failure. `details` is the database's `detail`. */
export function mapTablesRpcError(
  error: { code?: string; details?: string | null } | null | undefined,
): TablesActionFailure {
  const raw = error?.details ?? "";
  switch (error?.code) {
    case MANAGE_ERROR_CODES.invalid_input:
      if (raw === "label_taken") return { ok: false, error: "label_taken" };
      if (raw === "too_many_areas") return { ok: false, error: "too_many_areas" };
      if (raw === "too_many_tables") return { ok: false, error: "too_many_tables" };
      if (raw === "too_many_map_elements") return { ok: false, error: "too_many_map_elements" };
      return {
        ok: false,
        error: "invalid_input",
        ...(TABLES_FIELDS.has(raw) ? { detail: raw } : {}),
      };
    case PLAN_ERROR_CODES.limit_reached:
      return raw === "max_areas"
        ? { ok: false, error: "max_areas" }
        : { ok: false, error: "unavailable" };
    case PLAN_ERROR_CODES.feature_not_in_plan:
      return { ok: false, error: "not_in_plan" };
    case MANAGE_ERROR_CODES.forbidden:
      return { ok: false, error: "forbidden" };
    case MANAGE_ERROR_CODES.not_found:
      return { ok: false, error: "not_found" };
    case MANAGE_ERROR_CODES.stale_version:
      return { ok: false, error: "stale_version" };
    case MANAGE_ERROR_CODES.map_conflict:
      return { ok: false, error: "map_conflict", ...(CONFLICTS.has(raw) ? { detail: raw } : {}) };
    case MANAGE_ERROR_CODES.area_not_empty:
      return {
        ok: false,
        error: "area_not_empty",
        ...(NOT_EMPTY.has(raw) ? { detail: raw } : {}),
      };
    case MANAGE_ERROR_CODES.table_in_use: {
      const holder = parseHolder(raw);
      return { ok: false, error: "table_in_use", ...(holder ? { holder } : {}) };
    }
    case MANAGE_ERROR_CODES.reauth_required:
      return { ok: false, error: "reauth_required" };
    default:
      return { ok: false, error: "unavailable" };
  }
}
