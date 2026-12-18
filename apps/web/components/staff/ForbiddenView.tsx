"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { buttonClasses, LockIcon } from "@/components/ui";

/**
 * 403 body. forbidden.tsx gets no props, so the tenant slug comes from the
 * route params; the path form (/r/<slug>/...) vs subdomain form is read from
 * the visible pathname.
 */
export function ForbiddenView() {
  const { tenant } = useParams<{ tenant: string }>();
  const pathname = usePathname();
  const base = pathname.startsWith(`/r/${tenant}`) ? `/r/${tenant}` : "";
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-stretch justify-center gap-4 px-5 py-10 text-center">
      <span
        aria-hidden="true"
        className="mx-auto flex size-16 items-center justify-center rounded-pill bg-brand-soft text-brand-ink"
      >
        <LockIcon size={30} />
      </span>
      <h1 className="font-serif text-5xl leading-[1.06] tracking-tight text-ink">
        You don&apos;t have access to this page
      </h1>
      <p className="text-body text-ink-muted">
        Your account is signed in, but its role cannot open this area. Try another account.
      </p>
      <Link href={base || "/"} className={buttonClasses({ size: "lg" })}>
        Go to the restaurant page
      </Link>
      <Link href={`${base}/login`} className={buttonClasses({ variant: "outline", size: "lg" })}>
        Log in as another user
      </Link>
    </main>
  );
}
