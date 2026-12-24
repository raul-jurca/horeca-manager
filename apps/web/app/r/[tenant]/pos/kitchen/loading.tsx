import { StationSkeleton } from "@/components/pos/station/StationSkeleton";

export default function Loading() {
  return (
    <div data-theme="dark" className="min-h-[70dvh] rounded-card bg-canvas p-4 text-ink sm:p-6">
      <StationSkeleton station="kitchen" />
    </div>
  );
}
