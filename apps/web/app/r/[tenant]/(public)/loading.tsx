export default function Loading() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-4 p-4" aria-busy="true">
      <p className="sr-only" role="status">
        Loading menu…
      </p>
      <div className="h-9 w-2/3 animate-pulse rounded bg-neutral-200" />
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-14 animate-pulse rounded bg-neutral-100" />
      ))}
    </main>
  );
}
