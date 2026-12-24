import type { Metadata } from "next";
import { StationScreen } from "@/components/pos/station/StationScreen";

// The layout redirects signed-out visitors, so instant validation cannot render this segment
// (dev-only error). Opt out, as the other /pos pages do.
export const instant = false;

export const metadata: Metadata = { title: "Kitchen", robots: { index: false } };

export default function Page({ params }: PageProps<"/r/[tenant]/pos/kitchen">) {
  return <StationScreen params={params} station="kitchen" />;
}
