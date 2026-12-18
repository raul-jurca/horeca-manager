import Link from "next/link";

export function NotFoundView({ message }: { message: string }) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">Page not found</h1>
      <p className="text-neutral-700">{message}</p>
      <Link
        href="/"
        className="flex min-h-11 items-center rounded-lg bg-neutral-900 px-5 font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
      >
        Back to home
      </Link>
    </main>
  );
}
