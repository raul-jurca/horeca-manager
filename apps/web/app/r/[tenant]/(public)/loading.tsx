export default function Loading() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-4 px-5 py-6 sm:px-8" aria-busy="true">
      <p className="sr-only" role="status">
        Loading menu…
      </p>
      <div className="h-14 w-2/3 animate-pulse rounded-lg bg-surface-sunken motion-reduce:animate-none" />
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="h-20 animate-pulse rounded-card bg-surface-sunken motion-reduce:animate-none"
        />
      ))}
    </main>
  );
}
