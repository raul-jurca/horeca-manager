import { reservationsCopy } from "@/lib/copy/reservations";

export default function BookingNotFound() {
  const copy = reservationsCopy.link;
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-5 py-12 text-center">
      <h1 className="font-serif text-[40px] leading-[44px] tracking-tight text-ink">
        {copy.notFoundTitle}
      </h1>
      <p className="text-body text-ink-muted">{copy.notFoundBody}</p>
    </main>
  );
}
