/** Fallback for the menu: category bar, title and two sections, same heights as the real page. */
export default function MenuLoading() {
  const block = "animate-pulse bg-surface-sunken motion-reduce:animate-none";
  return (
    <div aria-busy="true">
      <p className="sr-only" role="status">
        Loading menu…
      </p>
      <div className="border-b border-line px-5 sm:px-8">
        <div className="mx-auto flex w-full max-w-3xl gap-2 py-2">
          {[28, 24, 32].map((w, i) => (
            <div key={i} className={`h-11 rounded-pill ${block}`} style={{ width: `${w * 4}px` }} />
          ))}
        </div>
      </div>
      <div className="mx-auto w-full max-w-3xl space-y-8 px-5 pt-6 pb-12 sm:px-8">
        <div className={`h-12 w-40 rounded-lg ${block} sm:h-[60px]`} />
        {[0, 1].map((i) => (
          <div key={i} className="space-y-3">
            <div className={`h-10 w-48 rounded-lg ${block}`} />
            <div className={`h-72 rounded-card ${block}`} />
          </div>
        ))}
      </div>
    </div>
  );
}
