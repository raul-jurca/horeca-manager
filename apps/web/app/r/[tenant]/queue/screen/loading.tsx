/** Skeleton of the entrance screen while the queue loads. */
export default function QueueScreenLoading() {
  return (
    <main aria-busy="true" className="grid min-h-dvh grid-cols-1 landscape:grid-cols-[5fr_7fr]">
      <p className="sr-only" role="status">
        Loading
      </p>
      <div
        aria-hidden="true"
        className="animate-pulse bg-surface-sunken motion-reduce:animate-none"
      />
      <div aria-hidden="true" className="space-y-4 p-12">
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-20 animate-pulse rounded-card bg-surface-sunken motion-reduce:animate-none"
          />
        ))}
      </div>
    </main>
  );
}
