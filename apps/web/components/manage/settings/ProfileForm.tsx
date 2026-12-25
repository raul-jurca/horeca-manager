"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import type { ManageProfile, TenantRole } from "@repo/shared";
import { updateProfileAction } from "@/app/r/[tenant]/manage/settings/actions";
import { SETTINGS_COPY as C, settingsErrorText } from "@/lib/copy/manage-settings";
import { Button, Card, FieldError, Input, Label } from "@/components/ui";
import { FormNotice, notice, type FormNoticeValue } from "../FormNotice";
import { selectClass } from "../staff/select-class";

/**
 * Profile (spec 006 AC 6). Name, description, address and phone are for owners and managers; the timezone and the
 * country are the owner's (a manager sees them as text and never sends them). On the demo tenant the text is read-only
 * (Q-Y). The database decides; every error shows as words.
 */
export function ProfileForm({
  slug,
  profile,
  viewerRole,
  isDemo,
  timezones,
  countries,
}: {
  slug: string;
  profile: ManageProfile;
  viewerRole: TenantRole;
  isDemo: boolean;
  timezones: string[];
  countries: { code: string; dialCode: string }[];
}) {
  const router = useRouter();
  const uid = useId();
  const isOwner = viewerRole === "owner";
  const [name, setName] = useState(profile.name);
  const [description, setDescription] = useState(profile.description ?? "");
  const [address, setAddress] = useState(profile.address ?? "");
  const [phone, setPhone] = useState(profile.phone ?? "");
  const [timezone, setTimezone] = useState(profile.timezone);
  const [country, setCountry] = useState<string>(profile.country);
  const [result, setResult] = useState<FormNoticeValue>(null);
  const [fieldError, setFieldError] = useState<{ field: string; id: number } | null>(null);
  const [pending, start] = useTransition();
  const dial = countries.find((c) => c.code === country)?.dialCode;
  const countryChanged = country !== profile.country;
  const canSave = !isDemo || isOwner;

  // The first field the server named takes focus (after the result line, which also focuses itself).
  useEffect(() => {
    if (fieldError) document.getElementById(`${uid}-${fieldError.field}`)?.focus();
  }, [fieldError, uid]);
  const fieldText = (f: string) => (fieldError?.field === f ? C.profile.fieldErrors[f] : undefined);
  const aria = (f: string) =>
    fieldError?.field === f
      ? { "aria-invalid": true as const, "aria-describedby": `${uid}-${f}-error` }
      : {};

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setResult(null);
    setFieldError(null);
    start(async () => {
      const res = await updateProfileAction(slug, {
        name,
        description,
        address,
        phone,
        ...(isOwner ? { timezone, country } : {}),
      });
      if (res.ok) {
        setResult(notice("ok", C.profile.saved));
        router.refresh();
        return;
      }
      if (res.error === "invalid_input" && res.detail && C.profile.fieldErrors[res.detail])
        setFieldError({ field: res.detail, id: Date.now() });
      setResult(notice("error", settingsErrorText(res.error, res)));
      if (res.error === "reauth_required" || res.error === "signed_out") router.refresh();
    });
  }

  const textLocked = isDemo;
  return (
    <Card as="section" aria-labelledby={`${uid}-title`} className="space-y-4">
      <h2 id={`${uid}-title`} className="text-heading font-semibold text-ink">
        {C.profile.title}
      </h2>
      {isDemo ? (
        <p className="rounded-lg bg-info-soft px-4 py-3 text-body text-info-ink">
          {C.profile.demoNote}
        </p>
      ) : null}
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <div className="sm:col-span-2">
          <Input
            id={`${uid}-name`}
            label={C.profile.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={textLocked}
            required
            maxLength={120}
            error={fieldText("name")}
          />
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor={`${uid}-description`}>{C.profile.description}</Label>
          <textarea
            id={`${uid}-description`}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={textLocked}
            maxLength={500}
            rows={3}
            {...aria("description")}
            className="rounded-field border border-line-strong bg-surface px-4 py-3 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-50"
          />
          <FieldError id={`${uid}-description-error`}>{fieldText("description")}</FieldError>
        </div>
        <Input
          id={`${uid}-address`}
          label={C.profile.address}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          disabled={textLocked}
          maxLength={200}
          autoComplete="street-address"
          error={fieldText("address")}
        />
        <Input
          id={`${uid}-phone`}
          label={C.profile.phone}
          hint={C.profile.phoneHint}
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          disabled={textLocked}
          maxLength={40}
          error={fieldText("phone")}
        />

        {isOwner ? (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${uid}-timezone`}>{C.profile.timezone}</Label>
              <select
                id={`${uid}-timezone`}
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                {...aria("timezone")}
                className={selectClass}
              >
                {timezones.includes(timezone) ? null : <option value={timezone}>{timezone}</option>}
                {timezones.map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
              <FieldError id={`${uid}-timezone-error`}>{fieldText("timezone")}</FieldError>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${uid}-country`}>{C.profile.country}</Label>
              <select
                id={`${uid}-country`}
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                {...(fieldError?.field === "country"
                  ? aria("country")
                  : { "aria-describedby": countryChanged ? `${uid}-country-hint` : undefined })}
                className={selectClass}
              >
                {countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} (+{c.dialCode})
                  </option>
                ))}
              </select>
              <FieldError id={`${uid}-country-error`}>{fieldText("country")}</FieldError>
              {countryChanged && dial ? (
                <p id={`${uid}-country-hint`} className="text-body-sm text-ink-muted">
                  {C.profile.countryChange(dial)}
                </p>
              ) : null}
            </div>
          </>
        ) : (
          <dl className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
            <div>
              <dt className="text-body-sm font-medium text-ink">{C.profile.timezone}</dt>
              <dd className="text-body text-ink">{profile.timezone}</dd>
              <dd className="text-body-sm text-ink-muted">{C.profile.ownerOnly}</dd>
            </div>
            <div>
              <dt className="text-body-sm font-medium text-ink">{C.profile.country}</dt>
              <dd className="text-body text-ink">{profile.country}</dd>
              <dd className="text-body-sm text-ink-muted">{C.profile.ownerOnly}</dd>
            </div>
          </dl>
        )}

        <div className="space-y-3 sm:col-span-2">
          <FormNotice value={result} okPrefix={C.doneNote} errorPrefix={C.errorPrefix} />
          {canSave ? (
            <Button type="submit" loading={pending}>
              {pending ? C.profile.saving : C.profile.save}
            </Button>
          ) : null}
        </div>
      </form>
    </Card>
  );
}
