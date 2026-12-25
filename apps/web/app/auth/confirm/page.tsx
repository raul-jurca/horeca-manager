import type { Metadata } from "next";
import Link from "next/link";
import { confirmLink } from "@/app/auth/actions";
import { Button, buttonClasses, Card } from "@/components/ui";
import { ACCOUNT_COPY } from "@/lib/copy/account";

export const instant = false;

export const metadata: Metadata = {
  title: "Continue",
  robots: { index: false, follow: false },
  // The address carries a one-time token: never send it on as a Referer.
  referrer: "no-referrer",
};

const TYPES = ["recovery", "invite", "magiclink"] as const;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * `/auth/confirm` (spec 010 AC 9a): where every emailed auth link lands. Opening it uses nothing up: the
 * page only shows a "Continue" button that POSTs the token to `confirmLink`. That keeps mail scanners that
 * prefetch links, and links forwarded to someone else, from consuming the token or signing a browser in.
 */
export default async function ConfirmPage({ searchParams }: PageProps<"/auth/confirm">) {
  const sp = await searchParams;
  const tokenHash = first(sp.token_hash);
  const type = TYPES.find((t) => t === first(sp.type));
  const next = first(sp.next);
  const copy = ACCOUNT_COPY.confirm;

  return (
    <main className="flex flex-1 items-center justify-center bg-canvas px-5 py-10 text-ink sm:px-8">
      <Card as="section" className="w-full max-w-md space-y-6 sm:px-8 sm:py-8">
        {tokenHash && tokenHash.length <= 256 && type ? (
          <>
            <header className="space-y-1">
              <h1 className="text-title font-semibold text-ink">{copy.title}</h1>
              <p className="text-body text-ink-muted">{copy.body}</p>
            </header>
            <form action={confirmLink}>
              <input type="hidden" name="token_hash" value={tokenHash} />
              <input type="hidden" name="type" value={type} />
              {next ? <input type="hidden" name="next" value={next} /> : null}
              <Button type="submit" size="block">
                {copy.submit}
              </Button>
            </form>
          </>
        ) : (
          <div role="alert" className="space-y-4">
            <h1 className="text-title font-semibold text-ink">{ACCOUNT_COPY.reset.expiredTitle}</h1>
            <p className="text-body text-ink-muted">{ACCOUNT_COPY.reset.expiredBody}</p>
            <Link href="/forgot-password" className={buttonClasses({ size: "block" })}>
              {ACCOUNT_COPY.reset.expiredAction}
            </Link>
          </div>
        )}
      </Card>
    </main>
  );
}
