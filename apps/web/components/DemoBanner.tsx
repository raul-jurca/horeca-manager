export function DemoBanner() {
  if (process.env.DEMO_MODE !== "true") return null;
  return (
    <div
      role="note"
      className="bg-warning-soft px-4 py-2 text-center text-body-sm font-medium text-warning-ink"
    >
      Demo — data resets every night
    </div>
  );
}
