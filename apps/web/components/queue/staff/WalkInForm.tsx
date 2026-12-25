"use client";

import { QUEUE_NAME_MAX, type QueueArea } from "@repo/shared";
import { useId, useState, type FormEvent } from "react";
import { Button, FieldError, Input, cn } from "@/components/ui";
import { queueCopy } from "@/lib/copy/queue";
import { formatWait } from "@/lib/copy/queue";
import { parseParty, type WalkInPreview } from "@/lib/domain/queue/staff-view";
import type { SubmitResult } from "./Dialogs";
import { Problem } from "./Dialogs";

const copy = queueCopy.staff.walkIn;

export type WalkInValues = {
  name: string;
  party: number;
  phone: string | null;
  area_id: string | null;
};

/**
 * "Add to the queue" (spec 005 AC 7): name, party, optional phone and area, with a preview of the place and the
 * estimate the group would get. The server validates again (Zod, phone to E.164).
 */
export function WalkInForm({
  areas,
  maxParty,
  preview,
  onPreviewInput,
  onSubmit,
  busy,
}: {
  areas: QueueArea[];
  maxParty: number;
  preview: WalkInPreview | null;
  /** Tells the parent which party and area to preview. */
  onPreviewInput: (party: number | null, areaId: string | null) => void;
  onSubmit: (values: WalkInValues) => SubmitResult;
  busy: boolean;
}) {
  const ids = useId();
  const [name, setName] = useState("");
  const [partyText, setPartyText] = useState("2");
  const [phone, setPhone] = useState("");
  const [areaId, setAreaId] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ name?: string; party?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const party = parseParty(partyText, maxParty);

  function changeParty(text: string) {
    setPartyText(text);
    onPreviewInput(parseParty(text, maxParty), areaId);
  }
  function step(delta: number) {
    const base = party ?? 1;
    changeParty(String(Math.min(maxParty, Math.max(1, base + delta))));
  }
  function changeArea(id: string | null) {
    setAreaId(id);
    onPreviewInput(party, id);
  }

  async function handle(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    const next: { name?: string; party?: string } = {};
    if (trimmed.length < 1 || trimmed.length > QUEUE_NAME_MAX) next.name = copy.nameInvalid;
    if (party === null) next.party = copy.partyInvalid(maxParty);
    setErrors(next);
    setProblem(null);
    if (next.name || next.party || party === null) return;
    const message = await onSubmit({
      name: trimmed,
      party,
      phone: phone.trim() || null,
      area_id: areaId,
    });
    if (message !== null) return setProblem(message);
    setName("");
    setPhone("");
    setPartyText("2");
    setAreaId(null);
    onPreviewInput(2, null);
  }

  const previewText = preview
    ? queueCopy.staff.preview(
        preview.position,
        preview.eta_minutes === null
          ? queueCopy.staff.askStaff
          : preview.eta_minutes === 0
            ? queueCopy.staff.etaNow
            : `~${formatWait(preview.eta_minutes)}`,
      )
    : null;
  const options: { id: string | null; label: string }[] = [
    { id: null, label: copy.anywhere },
    ...areas.map((a) => ({ id: a.id, label: a.name })),
  ];

  return (
    <form onSubmit={handle} noValidate className="flex flex-col gap-4">
      <Input
        id={`${ids}-name`}
        label={copy.name}
        placeholder={copy.namePlaceholder}
        value={name}
        maxLength={QUEUE_NAME_MAX}
        autoComplete="off"
        onChange={(e) => setName(e.target.value)}
        error={errors.name}
      />
      <div className="flex flex-col gap-1.5">
        <div
          role="group"
          aria-labelledby={`${ids}-party-label`}
          className="flex items-center justify-between gap-3"
        >
          <span id={`${ids}-party-label`} className="text-body-sm font-medium text-ink">
            {copy.party}
          </span>
          <span className="inline-flex items-center rounded-pill border border-line-strong bg-surface">
            <button
              type="button"
              aria-label={copy.partyLess}
              onClick={() => step(-1)}
              className="size-12 rounded-pill text-xl text-ink focus-ring"
            >
              <span aria-hidden="true">−</span>
            </button>
            <input
              aria-labelledby={`${ids}-party-label`}
              inputMode="numeric"
              value={partyText}
              onChange={(e) => changeParty(e.target.value)}
              aria-invalid={errors.party ? true : undefined}
              aria-describedby={errors.party ? `${ids}-party-error` : undefined}
              className="tn h-12 w-14 bg-transparent text-center text-base font-medium text-ink focus-visible:outline-2 focus-visible:outline-brand-ink"
            />
            <button
              type="button"
              aria-label={copy.partyMore}
              onClick={() => step(1)}
              className="size-12 rounded-pill text-xl text-ink focus-ring"
            >
              <span aria-hidden="true">+</span>
            </button>
          </span>
        </div>
        <FieldError id={`${ids}-party-error`}>{errors.party}</FieldError>
      </div>
      <Input
        id={`${ids}-phone`}
        label={copy.phone}
        hint={copy.phoneHint}
        type="tel"
        inputMode="tel"
        autoComplete="off"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
      />
      {areas.length > 1 ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-body-sm font-medium text-ink">{copy.area}</legend>
          <div className="flex flex-wrap gap-2">
            {options.map((o) => (
              <label key={o.id ?? "any"} className="relative">
                <input
                  type="radio"
                  name={`${ids}-area`}
                  checked={areaId === o.id}
                  onChange={() => changeArea(o.id)}
                  className="peer sr-only"
                />
                <span
                  className={cn(
                    "inline-flex min-h-11 cursor-pointer items-center rounded-pill border border-line-strong bg-surface px-4 text-body-sm font-medium text-ink",
                    "peer-checked:border-ink peer-checked:bg-ink peer-checked:text-canvas",
                    "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-ink",
                  )}
                >
                  {o.label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {previewText ? (
        <p data-testid="walk-in-preview" aria-live="polite" className="text-body-sm text-ink-muted">
          {previewText}
        </p>
      ) : null}
      <Problem>{problem}</Problem>
      <Button type="submit" size="block" loading={busy}>
        {busy ? copy.submitting : copy.submit}
      </Button>
    </form>
  );
}
