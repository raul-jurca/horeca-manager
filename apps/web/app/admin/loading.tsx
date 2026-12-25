export default function AdminLoading() {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="mx-auto w-full max-w-5xl space-y-3 px-5 py-6 sm:px-8"
    >
      <div className="h-8 w-48 animate-pulse rounded-md bg-surface-sunken" />
      <div className="h-24 animate-pulse rounded-card bg-surface-sunken" />
      <div className="h-24 animate-pulse rounded-card bg-surface-sunken" />
    </div>
  );
}
