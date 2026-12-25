/** Skeleton of the live page while the entry loads. */
export default function QueueLiveLoading() {
  return (
    <main
      aria-busy="true"
      className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center gap-5 px-5 pt-2 pb-12 sm:px-8"
    >
      <p className="sr-only" role="status">
        Loading
      </p>
      <div aria-hidden="true" className="flex w-full flex-col items-center gap-5">
        <div className="h-10 w-3/4 animate-pulse rounded-md bg-surface-sunken motion-reduce:animate-none" />
        <div className="size-56 animate-pulse rounded-pill bg-surface-sunken motion-reduce:animate-none" />
        <div className="h-12 w-40 animate-pulse rounded-md bg-surface-sunken motion-reduce:animate-none" />
        <div className="h-32 w-full animate-pulse rounded-card bg-surface-sunken motion-reduce:animate-none" />
      </div>
    </main>
  );
}
