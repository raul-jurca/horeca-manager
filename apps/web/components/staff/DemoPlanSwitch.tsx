"use client";

import { useId, useState, useSyncExternalStore, useTransition } from "react";
import { createPortal } from "react-dom";
import { PLAN_CODES, PLAN_NAMES, planCodeSchema, type PlanCode } from "@repo/shared";
import { setDemoPlan } from "@/app/r/[tenant]/plan-actions";
import { DEMO_PLAN_SLOT_ID } from "@/components/DemoBanner";
import { AlertIcon } from "@/components/ui";
import { PLAN_COPY } from "@/lib/copy/plans";

const subscribeNever = () => () => {};
const findSlot = () => document.getElementById(DEMO_PLAN_SLOT_ID);

/**
 * The demo plan dropdown (spec 013 AC 15-16), rendered by the /pos and /manage layouts for a
 * signed-in member of the demo tenant (the layout checks `is_demo`; real tenants never mount it).
 * It portals into the demo banner's slot, so it sits inside the banner without the tenant layout
 * having to read the session. The select is a 44 px hit area (transparent 8 px borders, negative margins)
 * drawn as a 28 px pill, so the banner is no taller than without it (the map needs the height). A native `<select>` works with keyboard, touch and screen readers.
 * The live region is always in the DOM, so changes to it are announced.
 *
 * `currentPlan` is the plan the server rendered; when the Realtime listener refreshes the layout into
 * a new plan, the select follows it.
 */
export function DemoPlanSwitch({
  tenantSlug,
  currentPlan,
}: {
  tenantSlug: string;
  currentPlan: PlanCode;
}) {
  // The banner is server-rendered outside this tree: look the slot up on the client only.
  const slot = useSyncExternalStore(subscribeNever, findSlot, () => null);
  const [selected, setSelected] = useState(currentPlan);
  const [seenPlan, setSeenPlan] = useState(currentPlan);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const selectId = useId();

  // The server's plan wins whenever it changes (after a refresh, or a switch from another device);
  // the message and the live region stay, so the announcement survives the refresh.
  if (seenPlan !== currentPlan) {
    setSeenPlan(currentPlan);
    setSelected(currentPlan);
  }

  function onChange(value: string) {
    const parsed = planCodeSchema.safeParse(value);
    if (!parsed.success) return;
    const plan = parsed.data;
    setSelected(plan);
    setMessage(null);
    startTransition(async () => {
      let result: Awaited<ReturnType<typeof setDemoPlan>>;
      try {
        result = await setDemoPlan(tenantSlug, plan);
      } catch {
        setSelected(currentPlan);
        setMessage({ kind: "error", text: PLAN_COPY.switchFailed });
        return;
      }
      if (result.ok) {
        setMessage({ kind: "ok", text: PLAN_COPY.switchDone(plan) });
      } else {
        setSelected(currentPlan);
        setMessage({ kind: "error", text: result.error.message || PLAN_COPY.switchFailed });
      }
    });
  }

  if (!slot) return null;
  return createPortal(
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
      <label htmlFor={selectId} className="text-body-sm font-medium">
        {PLAN_COPY.switchLabel}
      </label>
      <select
        id={selectId}
        value={selected}
        disabled={pending}
        onChange={(e) => onChange(e.target.value)}
        className="-my-3 h-11 rounded-pill border-y-8 border-transparent bg-surface bg-clip-padding px-3 text-body-sm font-medium text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60"
      >
        {PLAN_CODES.map((code) => (
          <option key={code} value={code}>
            {PLAN_NAMES[code]}
          </option>
        ))}
      </select>
      <p role="status" aria-live="polite" className="flex items-center gap-1 text-body-sm">
        {pending ? (
          PLAN_COPY.switchPending
        ) : message?.kind === "error" ? (
          <>
            <AlertIcon size={16} />
            <span>
              <span className="font-semibold">{PLAN_COPY.switchErrorPrefix}</span> {message.text}
            </span>
          </>
        ) : (
          (message?.text ?? null)
        )}
      </p>
    </div>,
    slot,
  );
}
