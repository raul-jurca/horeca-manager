import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Restaurant Platform",
  description:
    "Multi-tenant restaurant platform: POS, kitchen display, reservations and queue — portfolio demo.",
};

const demos = [
  { slug: "bistro", name: "Bistro Central" },
  { slug: "barul-vechi", name: "Barul Vechi" },
];

const link =
  "rounded-lg border border-neutral-300 px-4 py-3 min-h-11 flex items-center font-medium hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-8 p-6 sm:p-10">
      <header className="space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Restaurant Platform</h1>
        <p className="text-lg text-neutral-700">
          One platform for restaurants and bars: a public page with a QR menu, a POS for waiters, a
          kitchen display, online reservations and a queue that mixes online and walk-in guests.
          Every restaurant is its own tenant.
        </p>
      </header>
      <section aria-labelledby="demos-heading" className="space-y-3">
        <h2 id="demos-heading" className="text-xl font-semibold">
          Try a demo restaurant
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {demos.map((d) => (
            <li key={d.slug}>
              <Link href={`/r/${d.slug}`} className={link}>
                {d.name}
                <span aria-hidden="true" className="ml-auto">
                  →
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
