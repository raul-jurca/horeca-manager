import { ADMIN_COPY } from "@/lib/copy/admin";

export default function AdminForbidden() {
  const c = ADMIN_COPY.forbidden;
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-6 sm:px-8">
      <div role="alert" className="space-y-2 rounded-card border border-line bg-surface p-6">
        <h1 className="text-title font-semibold text-ink">{c.title}</h1>
        <p className="text-body text-ink-muted">{c.body}</p>
      </div>
    </main>
  );
}
