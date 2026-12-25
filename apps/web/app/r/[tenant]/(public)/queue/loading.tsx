/** Skeleton of the join page while the queue loads. */
export default function QueueLoading() {
  return (
    <main
      aria-busy="true"
      className="mx-auto w-full max-w-xl flex-1 space-y-5 px-5 pt-2 pb-12 sm:px-8"
    >
      <p className="sr-only" role="status">
        Loading
      </p>
      <div aria-hidden="true" className="space-y-5">
        <div className="h-11 w-40 animate-pulse rounded-pill bg-surface-sunken motion-reduce:animate-none" />
        <div className="h-12 w-3/4 animate-pulse rounded-md bg-surface-sunken motion-reduce:animate-none" />
        <div className="h-40 animate-pulse rounded-card bg-surface-sunken motion-reduce:animate-none" />
        <div className="h-14 animate-pulse rounded-field bg-surface-sunken motion-reduce:animate-none" />
        <div className="h-14 animate-pulse rounded-field bg-surface-sunken motion-reduce:animate-none" />
      </div>
    </main>
  );
}
