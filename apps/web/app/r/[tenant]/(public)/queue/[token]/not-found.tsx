import { queueCopy } from "@/lib/copy/queue";

export default function QueueLinkNotFound() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-5 py-12 text-center">
      <h1 className="font-serif text-[40px] leading-[44px] tracking-tight text-ink">
        {queueCopy.live.linkGone}
      </h1>
      <p className="text-body text-ink-muted">{queueCopy.live.linkGoneBody}</p>
    </main>
  );
}
