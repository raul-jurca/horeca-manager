import { LoadingRegion, TableMapSkeleton } from "@/components/ui";

/** `/pos`: the table map. The page has no outer Suspense, so this is the one placeholder (spec 014 AC 6). */
export default function PosLoading() {
  return (
    <LoadingRegion what="tables">
      <TableMapSkeleton />
    </LoadingRegion>
  );
}
