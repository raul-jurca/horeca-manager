import Link from "next/link";
import { adminSignOut } from "@/app/admin/actions";
import { ACCOUNT_COPY } from "@/lib/copy/account";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Button } from "@/components/ui";

/** Top bar of the signed-in admin pages: the area name, who is signed in, and sign-out (a plain form). */
export function AdminHeader({ email }: { email?: string }) {
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-8">
        <Link
          href="/admin"
          className="inline-flex min-h-11 items-center rounded-md font-semibold text-ink focus-ring"
        >
          {ADMIN_COPY.areaName}
        </Link>
        <div className="flex items-center gap-3">
          {email ? (
            <Link
              href="/admin/account"
              aria-label={ACCOUNT_COPY.links.accountOf(email)}
              className="inline-flex min-h-11 items-center rounded-pill px-3 text-body-sm text-ink-muted hover:bg-surface-sunken focus-ring"
            >
              {email}
            </Link>
          ) : null}
          <form action={adminSignOut}>
            <Button type="submit" variant="outline" size="sm">
              {ADMIN_COPY.signOut}
            </Button>
          </form>
        </div>
      </div>
    </header>
  );
}
