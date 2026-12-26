import { AccountSkeleton } from "@/components/account/AccountSkeleton";

/** `/account`: the staff header and the `main` column come from the layout, so this is only the sections. */
export default function AccountLoading() {
  return <AccountSkeleton />;
}
