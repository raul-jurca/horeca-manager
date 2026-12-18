import { RESERVED_SUBDOMAINS } from "@repo/shared";

export default function Home() {
  return (
    <main
      className="flex flex-1 items-center justify-center p-8"
      data-reserved-subdomains={RESERVED_SUBDOMAINS.length}
    >
      <h1 className="text-3xl font-semibold tracking-tight">Restaurant Platform</h1>
    </main>
  );
}
