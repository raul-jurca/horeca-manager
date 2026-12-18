// The layout redirects signed-out visitors, so instant validation cannot render
// this segment (dev-only error). Opt this segment out; the layout is `false` too.
export const instant = false;

export default function ManagePage() {
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Admin area</h1>
      <p className="mt-2 text-neutral-700">Admin area — coming in phase 6.</p>
    </>
  );
}
