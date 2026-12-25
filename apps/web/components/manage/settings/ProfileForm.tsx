"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import type { ManageProfile, TenantRole } from "@repo/shared";
import { updateProfileAction } from "@/app/r/[tenant]/manage/settings/actions";
import { SETTINGS_COPY as C, settingsErrorText } from "@/lib/copy/manage-settings";
import { Card, DescriptionList, Input, Notice, Select, Textarea } from "@/components/ui";
import { FormNotice, notice, type FormNoticeValue } from "../FormNotice";
import { PendingButton } from "../PendingButton";

/** A read-only value with the note that only the owner changes it. */
const ownerOnly = (value: string) => (
  <>
    <span className="block">{value}</span>
    <span className="block text-body-sm text-ink-muted">{C.profile.ownerOnly}</span>
  </>
);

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
      {isDemo ? <Notice tone="info">{C.profile.demoNote}</Notice> : null}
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
        <div className="sm:col-span-2">
          <Textarea
            id={`${uid}-description`}
            label={C.profile.description}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={textLocked}
            maxLength={500}
            rows={3}
            error={fieldText("description")}
          />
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
            <Select
              id={`${uid}-timezone`}
              label={C.profile.timezone}
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              error={fieldText("timezone")}
            >
              {timezones.includes(timezone) ? null : <option value={timezone}>{timezone}</option>}
              {timezones.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </Select>
            <Select
              id={`${uid}-country`}
              label={C.profile.country}
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              error={fieldText("country")}
              hint={countryChanged && dial ? C.profile.countryChange(dial) : undefined}
            >
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} (+{c.dialCode})
                </option>
              ))}
            </Select>
          </>
        ) : (
          <DescriptionList
            className="sm:col-span-2"
            items={[
              { key: "timezone", term: C.profile.timezone, details: ownerOnly(profile.timezone) },
              { key: "country", term: C.profile.country, details: ownerOnly(profile.country) },
            ]}
          />
        )}

        <div className="space-y-3 sm:col-span-2">
          <FormNotice value={result} okPrefix={C.doneNote} errorPrefix={C.errorPrefix} />
          {canSave ? (
            <PendingButton type="submit" pending={pending} pendingLabel={C.profile.saving}>
              {C.profile.save}
            </PendingButton>
          ) : null}
        </div>
      </form>
    </Card>
  );
}
