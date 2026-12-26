"use client";

import type { InboxColleague } from "@repo/shared";
import { Button, Modal, Notice, UserIcon } from "@/components/ui";
import { requestsCopy } from "@/lib/copy/requests";

const copy = requestsCopy.handOff;

/**
 * "Hand to a colleague" (spec 008 AC 19): the active owner, manager and waiter members, each a 44 px button. The
 * database refuses anyone else (GR007); `error` shows its answer inside the dialog.
 */
export function HandOffDialog({
  tableLabel,
  colleagues,
  userId,
  pending,
  error,
  onChoose,
  onClose,
}: {
  tableLabel: string;
  colleagues: readonly InboxColleague[];
  userId: string;
  pending: boolean;
  error: string | null;
  onChoose: (userId: string) => void;
  onClose: () => void;
}) {
  const others = colleagues.filter((c) => c.user_id !== userId);
  return (
    <Modal open onClose={onClose} title={copy.title(tableLabel)}>
      <div className="flex flex-col gap-4">
        <p className="text-body text-ink-muted">{copy.text}</p>
        {error ? <Notice tone="danger">{error}</Notice> : null}
        {others.length === 0 ? (
          <Notice tone="info">{copy.none}</Notice>
        ) : (
          <ul aria-label={copy.listLabel} className="flex flex-col gap-2">
            {others.map((c) => (
              <li key={c.user_id}>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => onChoose(c.user_id)}
                  className="flex min-h-12 w-full items-center gap-3 rounded-md border border-line-strong bg-surface px-4 text-left text-body font-medium text-ink hover:bg-surface-sunken focus-ring disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <UserIcon size={18} className="shrink-0 text-ink-muted" />
                  <span className="flex-1 truncate">{c.display_name}</span>
                  <span className="text-body-sm text-ink-muted">{c.role}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end">
          <Button variant="outline" onClick={onClose}>
            {copy.cancel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
