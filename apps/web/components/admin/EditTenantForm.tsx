"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { AdminTenantDetail } from "@repo/shared";
import { updateTenant } from "@/app/admin/tenants/actions";
import type { AdminActionError } from "@/lib/auth/admin-types";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Input, PendingButton, Select } from "@/components/ui";
import { FormNotice, notice, type FormNoticeValue } from "@/components/manage/FormNotice";
import { AdminError } from "./AdminError";

/** Edit the name and timezone (spec 009 amendment 2, AC 17). The slug is shown but cannot change. */
export function EditTenantForm({
  tenant,
  timezones,
}: {
  tenant: Pick<AdminTenantDetail, "id" | "name" | "slug" | "timezone">;
  timezones: string[];
}) {
  const router = useRouter();
  const c = ADMIN_COPY.edit;
  const [name, setName] = useState(tenant.name);
  const [timezone, setTimezone] = useState(tenant.timezone);
  const [saved, setSaved] = useState<FormNoticeValue>(null);
  const [error, setError] = useState<AdminActionError | null>(null);
  const [pending, startTransition] = useTransition();

  // A zone the list does not know (set by hand in the database) stays selectable.
  const zones = timezones.includes(tenant.timezone) ? timezones : [tenant.timezone, ...timezones];
  const trimmed = name.trim();
  const nameOk = trimmed.length >= 1 && trimmed.length <= 80;
  const unchanged = trimmed === tenant.name && timezone === tenant.timezone;

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!nameOk || unchanged || pending) return;
    setSaved(null);
    setError(null);
    startTransition(async () => {
      const result = await updateTenant({ tenant_id: tenant.id, name, timezone });
      if (result.ok) {
        setName(result.data.name);
        setSaved(notice("ok", c.saved));
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <section aria-labelledby="edit-heading" className="space-y-4">
      <h2 id="edit-heading" className="text-heading font-semibold text-ink">
        {c.heading}
      </h2>
      <form onSubmit={save} noValidate className="space-y-4">
        <Input
          id="edit-name"
          name="name"
          label={c.name}
          required
          maxLength={80}
          autoComplete="off"
          value={name}
          error={!nameOk ? ADMIN_COPY.errors.invalid_input : undefined}
          onChange={(e) => {
            setName(e.target.value);
            setSaved(null);
          }}
        />
        <Select
          id="edit-timezone"
          name="timezone"
          label={c.timezone}
          required
          value={timezone}
          onChange={(e) => {
            setTimezone(e.target.value);
            setSaved(null);
          }}
        >
          {zones.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </Select>
        <p className="text-body-sm text-ink-subtle">
          <span className="font-mono">{tenant.slug}</span>. {c.slugNote}
        </p>
        <PendingButton
          type="submit"
          disabled={!nameOk || unchanged}
          pending={pending}
          pendingLabel={c.pending}
        >
          {c.submit}
        </PendingButton>
      </form>
      <FormNotice
        value={saved}
        okPrefix={ADMIN_COPY.successPrefix}
        errorPrefix={ADMIN_COPY.errorPrefix}
      />
      {error ? <AdminError error={error} next={`/admin/tenants/${tenant.id}`} /> : null}
    </section>
  );
}
