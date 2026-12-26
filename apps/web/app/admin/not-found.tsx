import Link from "next/link";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Card, buttonClasses } from "@/components/ui";

export default function AdminNotFound() {
  const c = ADMIN_COPY.notFound;
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-6 sm:px-8">
      <Card className="flex flex-col items-start gap-3">
        <h1 className="text-title font-semibold text-ink">{c.title}</h1>
        <Link href="/admin" className={buttonClasses({ variant: "outline" })}>
          {c.back}
        </Link>
      </Card>
    </main>
  );
}
