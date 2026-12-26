"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { replaceTableCodeAction } from "@/app/r/[tenant]/manage/qr/actions";
import { Button, Modal, Notice } from "@/components/ui";
import { tableCodesCopy as copy } from "@/lib/copy/guest-request";

/**
 * "Replace code" with a confirm step (spec 008 AC 5). The action re-checks role, plan and the manage token on the server;
 * a lapsed manage session comes back as `reauth_required` and sends the manager to the unlock page.
 */
export function ReplaceCodeButton({
  slug,
  tableId,
  label,
}: {
  slug: string;
  tableId: string;
  label: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  function confirm() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await replaceTableCodeAction(slug, { table_id: tableId });
        if (res.ok) {
          setOpen(false);
          setDone(true);
          router.refresh();
        } else {
          setError(copy.errors[res.error] ?? copy.errors.unavailable ?? "");
          if (res.error === "reauth_required") router.refresh();
        }
      } catch {
        setError(copy.errors.unavailable ?? "");
      }
    });
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setDone(false);
          setError(null);
          setOpen(true);
        }}
        aria-label={`${copy.replace}: table ${label}`}
      >
        {copy.replace}
      </Button>
      {done ? (
        <p role="status" className="text-body-sm text-ink-muted">
          {copy.replacedDone(label)}
        </p>
      ) : null}
      <Modal
        open={open}
        onClose={() => (pending ? undefined : setOpen(false))}
        title={copy.replaceTitle(label)}
      >
        <div className="space-y-4">
          <p className="text-body text-ink">{copy.replaceBody}</p>
          {error ? <Notice tone="danger">{error}</Notice> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              {copy.replaceCancel}
            </Button>
            <Button variant="danger" onClick={confirm} loading={pending}>
              {copy.replaceConfirm}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
