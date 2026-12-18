"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";

const linkClass =
  "flex min-h-11 items-center rounded-lg px-5 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";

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
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">
        You don&apos;t have access to this page
      </h1>
      <p className="text-neutral-700">
        Your account is signed in, but its role cannot open this area. Try another account.
      </p>
      <Link href={base || "/"} className={`${linkClass} bg-neutral-900 text-white`}>
        Go to the restaurant page
      </Link>
      <Link href={`${base}/login`} className={`${linkClass} border border-neutral-400`}>
        Log in as another user
      </Link>
    </main>
  );
}
