/** Fallback for an item page. */
export default function ItemLoading() {
  const block = "animate-pulse bg-surface-sunken motion-reduce:animate-none";
  return (
    <main
      className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-5 pt-2 pb-12 sm:px-8"
      aria-busy="true"
    >
      <p className="sr-only" role="status">
        Loading dish…
      </p>
      <div className={`h-11 w-48 rounded-lg ${block}`} />
      <div className={`h-12 w-3/4 rounded-lg ${block}`} />
      <div className={`h-24 rounded-lg ${block}`} />
    </main>
  );
}
