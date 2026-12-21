/** Fallback for the restaurant page: header, button and two cards at their final heights. */
export default function Loading() {
  const block = "animate-pulse bg-surface-sunken motion-reduce:animate-none";
  return (
    <main
      className="mx-auto w-full max-w-3xl flex-1 space-y-8 px-5 pt-4 pb-12 sm:px-8"
      aria-busy="true"
    >
      <p className="sr-only" role="status">
        Loading…
      </p>
      <div className="space-y-4">
        <div className={`h-12 w-2/3 rounded-lg ${block} sm:h-[60px]`} />
        <div className={`h-8 w-56 rounded-pill ${block}`} />
        <div className={`h-14 w-40 rounded-pill ${block}`} />
      </div>
      <div className={`h-32 rounded-card ${block}`} />
      <div className={`h-96 rounded-card ${block}`} />
    </main>
  );
}
