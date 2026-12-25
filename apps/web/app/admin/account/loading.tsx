import { AdminHeaderSkeleton } from "@/components/admin/AdminHeaderSkeleton";
import { AccountSkeleton } from "@/components/account/AccountSkeleton";

/** `/admin/account`: the header bar, then the account sections in the page's narrow column. */
export default function AdminAccountLoading() {
  return (
    <>
      <AdminHeaderSkeleton />
      <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-6 sm:px-8">
        <AccountSkeleton />
      </main>
    </>
  );
}
