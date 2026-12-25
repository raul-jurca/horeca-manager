"use client";

import { useActionState } from "react";
import { adminReauth } from "@/app/admin/actions";
import type { AdminFormResult } from "@/lib/auth/admin-types";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Button, Input } from "@/components/ui";
import { AdminError } from "./AdminError";

/** Password confirmation for the signed-in admin. The email comes from the session, not the form. */
export function AdminReauthForm({ next }: { next?: string }) {
  const [state, formAction, pending] = useActionState<AdminFormResult | null, FormData>(
    adminReauth,
    null,
  );
  const copy = ADMIN_COPY.reauth;

  return (
    <form action={formAction} className="space-y-4">
      {state && !pending ? <AdminError error={state.error} next={next} /> : null}
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <Input
        id="password"
        name="password"
        type="password"
        label={copy.passwordLabel}
        autoComplete="current-password"
        required
        autoFocus
      />
      <Button type="submit" size="block" loading={pending}>
        {pending ? copy.pending : copy.submit}
      </Button>
    </form>
  );
}
