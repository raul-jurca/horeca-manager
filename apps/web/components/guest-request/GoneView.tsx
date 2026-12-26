import Link from "next/link";
import { buttonClasses } from "@/components/ui";
import { guestRequestCopy } from "@/lib/copy/guest-request";

/**
 * "This code no longer works" (spec 008 AC 9): an unknown or replaced code, or a deleted table. The text does not say
 * whether the code ever existed. `homeHref` is the restaurant's public page.
 */
export function GoneView({ homeHref }: { homeHref: string }) {
  const c = guestRequestCopy.gone;
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-5 py-12 text-center">
      <h1 className="font-serif text-[40px] leading-[44px] tracking-tight text-ink">{c.heading}</h1>
      <p className="text-body text-ink-muted">{c.body}</p>
      <Link href={homeHref} className={buttonClasses({ variant: "outline", size: "lg" })}>
        {c.home}
      </Link>
    </main>
  );
}
