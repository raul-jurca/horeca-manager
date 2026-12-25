import { ACTION_GROUPS } from "@repo/shared";
import Link from "next/link";
import { Button, Checkbox, CheckboxGroup, Input, Select, buttonClasses } from "@/components/ui";
import { ACTIVITY_COPY } from "@/lib/copy/manage-activity";
import type { ActivityFeedData } from "@/lib/manage/activity";

const C = ACTIVITY_COPY.filters;

/**
 * The filters, a plain GET form: no client code, so the URL is the state (shareable, back button works, 4G friendly).
 * Groups are all ticked by default. Bookings and Queue stay listed on Service, marked "Full plan only": the database
 * leaves those rows out there, and "all groups" stays the plain default URL on every plan.
 */
export function ActivityFilters({
  data,
  resetHref,
}: {
  data: Pick<ActivityFeedData, "form" | "options" | "filtered" | "hasBookings" | "hasQueue">;
  resetHref: string;
}) {
  const { form, options } = data;
  const unavailable = new Set<string>([
    ...(data.hasBookings ? [] : ["bookings"]),
    ...(data.hasQueue ? [] : ["queue"]),
  ]);
  return (
    <form method="get" className="space-y-4 rounded-card border border-line bg-surface p-4">
      <h2 className="sr-only">{C.legend}</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Input
          id="activity-from"
          name="from"
          type="date"
          label={C.from}
          defaultValue={form.from}
          required
        />
        <Input
          id="activity-to"
          name="to"
          type="date"
          label={C.to}
          defaultValue={form.to}
          required
        />
        <Select id="activity-table" name="table" label={C.table} defaultValue={form.table}>
          <option value="">{C.allTables}</option>
          {options.tables.map((t) => (
            <option key={t.id} value={t.id}>
              {t.archived ? `${t.label} ${C.archived}` : t.label}
            </option>
          ))}
        </Select>
        <Input
          id="activity-order"
          name="order"
          label={C.order}
          hint={C.orderHint}
          inputMode="numeric"
          pattern="[1-9][0-9]{0,8}"
          defaultValue={form.order}
        />
        <Select id="activity-staff" name="staff" label={C.staff} defaultValue={form.staff}>
          <option value="">{C.allStaff}</option>
          {options.staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </Select>
      </div>
      <CheckboxGroup id="activity-groups" legend={C.groups} hint={C.groupsHint}>
        <div className="flex flex-wrap gap-x-5">
          {ACTION_GROUPS.map((g) => (
            <Checkbox
              key={g}
              id={`activity-group-${g}`}
              name="g"
              value={g}
              defaultChecked={form.groups.includes(g)}
              label={
                <>
                  {ACTIVITY_COPY.groups[g]}
                  {unavailable.has(g) ? (
                    <span className="ml-3 text-body-sm text-ink-subtle">{C.fullPlanOnly}</span>
                  ) : null}
                </>
              }
            />
          ))}
        </div>
      </CheckboxGroup>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit">{C.apply}</Button>
        {data.filtered ? (
          <Link href={resetHref} prefetch={false} className={buttonClasses({ variant: "outline" })}>
            {C.reset}
          </Link>
        ) : null}
      </div>
    </form>
  );
}
