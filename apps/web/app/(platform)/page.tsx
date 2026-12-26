import type { Metadata } from "next";
import Link from "next/link";
import { getDemoTenant } from "@/lib/tenant/get-demo-tenant";
import { legalCopy } from "@/lib/copy/legal";
import { Card, ChefIcon, GridIcon, QueueIcon, CalendarIcon, ReceiptIcon } from "@/components/ui";

export const metadata: Metadata = {
  title: "Restaurant Platform",
  description:
    "Multi-tenant restaurant platform: POS, kitchen display, reservations and queue — portfolio demo.",
};

const features = [
  { label: "Public page and QR menu", icon: <ReceiptIcon size={22} /> },
  { label: "POS for waiters", icon: <GridIcon size={22} /> },
  { label: "Kitchen display", icon: <ChefIcon size={22} /> },
  { label: "Online reservations", icon: <CalendarIcon size={22} /> },
  { label: "Online and walk-in queue", icon: <QueueIcon size={22} /> },
];

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink";

export default async function Home() {
  const demo = await getDemoTenant();
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-12 px-5 py-10 sm:px-8 sm:py-16">
      <header className="space-y-5">
        <p className="font-semibold text-brand-ink">Horeca Manager</p>
        <h1 className="font-serif text-[54px] leading-[0.98] tracking-tight text-ink sm:text-display-xl sm:leading-[60px]">
          Restaurant Platform
        </h1>
        <p className="max-w-2xl text-[19px] leading-[30px] text-ink-muted">
          One platform for restaurants and bars: a public page with a QR menu, a POS for waiters, a
          kitchen display, online reservations and a queue that mixes online and walk-in guests.
          Every restaurant is its own tenant.
        </p>
      </header>

      <section aria-labelledby="features-heading" className="space-y-4">
        <h2 id="features-heading" className="sr-only">
          What is included
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <li key={f.label}>
              <Card
                variant="inset"
                className="flex items-center gap-3 border border-line bg-surface font-medium"
              >
                <span aria-hidden="true" className="text-brand-ink">
                  {f.icon}
                </span>
                {f.label}
              </Card>
            </li>
          ))}
        </ul>
      </section>

      {demo ? (
        <section aria-labelledby="demo-heading" className="space-y-4">
          <h2 id="demo-heading" className="font-serif text-4xl leading-[1.06] tracking-tight">
            Try the demo
          </h2>
          <p className="max-w-2xl text-ink-muted">
            Sign in to {demo.name} as a manager, waiter, kitchen or host with one click. The data is
            fictional and resets every night.
          </p>
          <Link
            href={`/r/${demo.slug}/login`}
            className={`flex min-h-14 max-w-xl items-center rounded-card border border-line bg-surface px-6 py-5 font-serif text-3xl text-ink transition-colors hover:border-line-strong hover:bg-surface-sunken ${focus}`}
          >
            Try the demo
            <span aria-hidden="true" className="ml-auto font-sans text-xl text-brand-ink">
              →
            </span>
          </Link>
        </section>
      ) : null}

      <footer className="border-t border-line pt-4">
        <nav aria-label={legalCopy.navLabel} className="flex flex-wrap gap-x-4">
          <Link
            href="/privacy"
            className={`inline-flex min-h-11 items-center font-medium text-brand-ink underline underline-offset-4 ${focus}`}
          >
            {legalCopy.privacyLink}
          </Link>
          <Link
            href="/terms"
            className={`inline-flex min-h-11 items-center font-medium text-brand-ink underline underline-offset-4 ${focus}`}
          >
            {legalCopy.termsLink}
          </Link>
        </nav>
      </footer>
    </main>
  );
}
