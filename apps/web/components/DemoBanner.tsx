export function DemoBanner() {
  if (process.env.DEMO_MODE !== "true") return null;
  return (
    <div role="note" className="bg-amber-100 px-4 py-1.5 text-center text-sm text-amber-950">
      Demo — data resets every night
    </div>
  );
}
