"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type FormEvent,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import type { QueueArea } from "@repo/shared";
import { joinQueue, subscribePush } from "@/app/r/[tenant]/queue/actions";
import { PartyStepper } from "@/components/reservations/PartyStepper";
import {
  EmptyState,
  FieldError,
  Input,
  Notice,
  PendingButton,
  Select,
  Switch,
} from "@/components/ui";
import { formatWait, queueCopy } from "@/lib/copy/queue";
import {
  describeJoinError,
  estimateForNewParty,
  firstInvalidField,
  runsPastClosing,
  validateJoin,
  type JoinErrors,
  type JoinField,
} from "@/lib/domain/queue/guest";
import { storeEntry } from "@/lib/queue/guest-storage";
import { useQueueStatus } from "@/lib/queue/poll";
import type { StatusSnapshot } from "@/lib/queue/poll-fetch";
import { askPermission, browserPushSupported, subscribeBrowser } from "@/lib/queue/push-client";
import { useStoredEntryCheck } from "@/lib/queue/use-stored-entry";
import { HONEYPOT_FIELD } from "@/lib/reservations/honeypot";

const copy = queueCopy.join;

const FIELD_IDS: Record<JoinField, string> = {
  name: "queue-name",
  party: "queue-party",
  phone: "queue-phone",
  area_id: "queue-area",
};

export type JoinFormProps = {
  slug: string;
  initial: StatusSnapshot;
  areas: readonly QueueArea[];
  /** ISO instant the restaurant closes today (a table after it is "past closing"), or null. */
  closesAt: string | null;
  /** Set on the demo tenant only: the fictional first name to prefill, and the notice is shown. */
  demoName: string | null;
  /** The VAPID public key when push is configured on the server, else null (the switch is hidden). */
  publicKey: string | null;
  /** The privacy and terms line under the submit button (spec 007 AC 24), rendered on the server. */
  consent?: ReactNode;
};

const noSubscribe = () => () => {};

export function JoinForm({
  slug,
  initial,
  areas,
  closesAt,
  demoName,
  publicKey,
  consent,
}: JoinFormProps) {
  const router = useRouter();
  const pathname = usePathname();
  const uid = useId();
  const [pending, startTransition] = useTransition();
  const [redirecting, setRedirecting] = useState(false);

  const poll = useQueueStatus({ slug, initialData: initial });
  const snap = poll.data ?? initial;
  const { max_party: maxParty, accepting, open_now: openNow } = snap.status;

  const [party, setParty] = useState(() => Math.min(2, maxParty));
  const [name, setName] = useState(demoName ?? "");
  const [phone, setPhone] = useState("");
  const [areaId, setAreaId] = useState<string | null>(null);
  const [notify, setNotify] = useState(false);
  const [notifyMessage, setNotifyMessage] = useState<string | null>(null);
  const [honeypot, setHoneypot] = useState("");
  const [errors, setErrors] = useState<JoinErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);

  const pushAvailable =
    useSyncExternalStore(noSubscribe, browserPushSupported, () => false) && publicKey !== null;

  const goLive = useCallback(
    (token: string) => router.replace(`${pathname.replace(/\/$/, "")}/${token}`),
    [router, pathname],
  );
  const checking = useStoredEntryCheck(slug, goLive, !redirecting);

  const busy = pending || redirecting;
  const submitting = useRef(false);
  const focused = useRef(0);
  useEffect(() => {
    if (!focus || busy || focused.current === focus.n) return;
    focused.current = focus.n;
    document.getElementById(focus.id)?.focus();
  }, [focus, busy]);
  const moveFocus = (id: string) => setFocus((f) => ({ id, n: (f?.n ?? 0) + 1 }));

  const effectiveParty = Math.min(party, maxParty);
  const estimate = estimateForNewParty(snap.inputs, effectiveParty, areaId);
  const pastClosing = runsPastClosing(snap.serverNow, estimate?.minutes ?? null, closesAt);

  async function toggleNotify() {
    if (notify) {
      setNotify(false);
      return;
    }
    setNotifyMessage(null);
    const permission = await askPermission();
    if (permission === "granted") setNotify(true);
    else setNotifyMessage(queueCopy.notify.denied);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || submitting.current) return;
    const result = validateJoin({ name, party: effectiveParty, phone, areaId }, maxParty);
    if (!result.ok) {
      setErrors(result.errors);
      setFormError(null);
      const first = firstInvalidField(result.errors);
      if (first) moveFocus(FIELD_IDS[first]);
      return;
    }
    setErrors({});
    setFormError(null);
    submitting.current = true;
    startTransition(async () => {
      let res;
      try {
        res = await joinQueue(slug, { ...result.input, [HONEYPOT_FIELD]: honeypot });
      } catch {
        submitting.current = false;
        setFormError(queueCopy.errors.internal);
        moveFocus("queue-error");
        return;
      }
      if (res.ok) {
        const { token } = res.data;
        let push = false;
        if (notify && publicKey) {
          const keys = await subscribeBrowser(publicKey);
          if (keys) push = (await subscribePush(slug, { token, ...keys })).ok;
        }
        storeEntry(slug, { token, push });
        setRedirecting(true);
        router.push(`${pathname.replace(/\/$/, "")}/${token}`);
        return;
      }
      submitting.current = false;
      const view = describeJoinError(res.error);
      if (view.field) {
        setErrors({ [view.field]: view.message });
        moveFocus(FIELD_IDS[view.field]);
      } else {
        setFormError(view.message);
        moveFocus("queue-error");
      }
    });
  }

  if (!accepting || !openNow) {
    return (
      <div role="status">
        <EmptyState
          compact
          as="p"
          title={openNow ? copy.notAccepting : copy.closed}
          text={
            openNow
              ? queueCopy.errorDetails.queue_closed!.not_accepting
              : queueCopy.errorDetails.queue_closed!.hours
          }
        />
      </div>
    );
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="relative space-y-5"
      aria-busy={busy || undefined}
    >
      {checking ? <Notice tone="info">{copy.checkingStored}</Notice> : null}
      {demoName ? (
        <Notice
          tone="info"
          label={copy.demoLabel}
          title={copy.demoText}
          data-testid="demo-notice"
        />
      ) : null}

      <section
        aria-label={copy.estimateHeading}
        className="space-y-1 rounded-card border border-line bg-surface px-5 py-4"
      >
        <p className="text-body-sm text-ink-muted">{copy.estimateHeading}</p>
        <p
          aria-live="polite"
          className="font-serif text-[44px] leading-[48px] text-ink tabular-nums"
          data-testid="join-estimate"
        >
          {estimate === null || estimate.minutes === null
            ? copy.askStaffShort
            : estimate.minutes === 0
              ? queueCopy.card.waitNow
              : `~${formatWait(estimate.minutes)}`}
        </p>
        <p className="text-body text-ink-muted">{copy.ahead(snap.status.groups)}</p>
      </section>
      {pastClosing ? <Notice tone="info">{copy.pastClosing}</Notice> : null}

      <div id="queue-party" tabIndex={-1} className="outline-none">
        <PartyStepper value={effectiveParty} max={maxParty} onChange={setParty} />
        <FieldError id="queue-party-error">{errors.party}</FieldError>
      </div>

      <fieldset className="space-y-4" disabled={busy}>
        <legend className="sr-only">{copy.detailsLegend}</legend>
        <Input
          id={FIELD_IDS.name}
          label={copy.nameLabel}
          autoComplete="given-name"
          maxLength={30}
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={errors.name}
        />
        <Input
          id={FIELD_IDS.phone}
          label={copy.phoneLabel}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          hint={copy.phoneHint}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          error={errors.phone}
        />
        {areas.length > 1 ? (
          <Select
            id={FIELD_IDS.area_id}
            label={copy.areaLabel}
            value={areaId ?? ""}
            onChange={(e) => setAreaId(e.target.value === "" ? null : e.target.value)}
            error={errors.area_id}
          >
            <option value="">{copy.anywhere}</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        ) : null}

        {pushAvailable ? (
          <div className="space-y-1">
            <Switch
              id={`${uid}-notify`}
              label={copy.notifyLabel}
              onText={queueCopy.notify.on}
              offText={queueCopy.notify.off}
              checked={notify}
              onChange={() => void toggleNotify()}
              className="min-h-14 font-medium"
            />
            {notifyMessage ? (
              <p role="status" className="text-body-sm text-ink-muted">
                {notifyMessage}
              </p>
            ) : null}
          </div>
        ) : null}

        {/* Honeypot: out of sight, out of the tab order and the accessibility tree; a bot fills it. */}
        <div inert className="absolute -left-[9999px] size-px overflow-hidden">
          <label>
            Leave this field empty
            <input
              type="text"
              name={HONEYPOT_FIELD}
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </label>
        </div>
      </fieldset>

      {formError ? (
        <Notice
          id="queue-error"
          tone="danger"
          tabIndex={-1}
          className="outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
        >
          {formError}
        </Notice>
      ) : null}

      <PendingButton type="submit" size="block" pending={busy} pendingLabel={copy.submitting}>
        {copy.submit}
      </PendingButton>
      {consent}
      <p className="text-center text-body-sm text-ink-muted">{copy.submitHint}</p>
    </form>
  );
}
