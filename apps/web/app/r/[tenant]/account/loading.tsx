export default function AccountLoading() {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      <div className="h-8 w-40 animate-pulse rounded-md bg-surface-sunken" />
      <div className="h-40 animate-pulse rounded-card bg-surface-sunken" />
      <div className="h-64 animate-pulse rounded-card bg-surface-sunken" />
    </div>
  );
}
