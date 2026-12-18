import { buttonClasses } from "@/components/ui";
import Link from "next/link";

export function NotFoundView({ message }: { message: string }) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-5 px-5 py-10 text-center">
      <p aria-hidden="true" className="font-serif text-[96px] leading-[88px] text-brand-ink">
        404
      </p>
      <h1 className="font-serif text-5xl leading-[1.06] tracking-tight text-ink">Page not found</h1>
      <p className="text-[19px] leading-[30px] text-ink-muted">{message}</p>
      <Link href="/" className={buttonClasses({ size: "lg" })}>
        Back to home
      </Link>
    </main>
  );
}
