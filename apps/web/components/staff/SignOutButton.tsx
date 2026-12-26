"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button, Modal } from "@/components/ui";
import { notifyQueueChanged } from "@/lib/offline/channel";
import { browserStore } from "@/lib/offline/idb-store";
import { pwaCopy } from "@/lib/copy/pwa";
import type { QueueScope } from "@/lib/offline/types";

/**
 * The header's sign-out (spec 007 AC 32). Signing out deletes this user's unsent offline changes, so with any left it asks
 * first and says how many will be lost. With none, or without a scope, it is the plain form.
 */
export function SignOutButton({
  action,
  tenantSlug,
  scope,
}: {
  action: (formData: FormData) => void | Promise<void>;
  tenantSlug: string;
  scope?: QueueScope;
}) {
  const form = useRef<HTMLFormElement>(null);
  const confirmed = useRef(false);
  const [lost, setLost] = useState<number | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    if (confirmed.current || !scope) return;
    e.preventDefault();
    let count = 0;
    try {
      count = (await browserStore()?.list(scope))?.length ?? 0;
    } catch {
      count = 0;
    }
    if (count === 0) {
      confirmed.current = true;
      form.current?.requestSubmit();
    } else {
      setLost(count);
    }
  }

  async function signOutAndLose() {
    if (!scope) return;
    try {
      await browserStore()?.clear(scope);
      notifyQueueChanged(scope);
    } catch {
      // the items stay on this device but belong to this user: nobody else replays them
    }
    setLost(null);
    confirmed.current = true;
    form.current?.requestSubmit();
  }

  return (
    <>
      <form ref={form} action={action} onSubmit={(e) => void onSubmit(e)}>
        <input type="hidden" name="tenant" value={tenantSlug} />
        <Button type="submit" variant="outline" size="sm">
          Sign out
        </Button>
      </form>
      <Modal open={lost !== null} onClose={() => setLost(null)} title={pwaCopy.signOut.title}>
        <p className="mb-4 text-body text-ink-muted">{pwaCopy.signOut.body(lost ?? 0)}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => setLost(null)}>
            {pwaCopy.signOut.cancel}
          </Button>
          <Button variant="danger" onClick={() => void signOutAndLose()}>
            {pwaCopy.signOut.confirm}
          </Button>
        </div>
      </Modal>
    </>
  );
}
