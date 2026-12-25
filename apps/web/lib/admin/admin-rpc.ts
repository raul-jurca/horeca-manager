import "server-only";
import type { Database } from "@repo/shared";
import type { AdminContext } from "@/lib/auth/admin-types";
import { createServiceClient } from "@/lib/supabase/service";

type Functions = Database["public"]["Functions"];

/** The functions that take the admin's user id first: every `admin_*` function and `set_tenant_currency`. */
export type AdminRpcName = {
  [K in keyof Functions]: "p_admin_user_id" extends keyof Functions[K]["Args"] ? K : never;
}[keyof Functions];

/** The arguments of an admin function without the admin id, which only `adminRpc` adds. */
export type AdminRpcArgs<N extends AdminRpcName> = Omit<Functions[N]["Args"], "p_admin_user_id">;

/**
 * The only way to call an `admin_*` function or `set_tenant_currency` (spec 010 AC 11, plan N6). Since
 * migration 20270101000000 they are executable by the service role only, and each checks that
 * `p_admin_user_id` is a platform admin.
 *
 * `ctx` must be the context that `requireAdmin()` or `requireAdminResult()` returned: they checked the
 * session, the admin role and the re-auth token, and took `userId` from `auth.getUser()`. This function adds
 * that id as `p_admin_user_id`; callers cannot pass one (the type forbids it, and the id is set after the spread). Never call it with data that is not validated, and never with a `ctx` built by hand.
 */
export function adminRpc<N extends AdminRpcName>(
  ctx: AdminContext,
  name: N,
  args: AdminRpcArgs<N>,
) {
  // The generated overloads cannot follow a generic name; the argument types are enforced by the signature.
  return createServiceClient().rpc(
    name as never,
    {
      ...args,
      p_admin_user_id: ctx.userId,
    } as never,
  ) as unknown as PromiseLike<{
    data: Functions[N]["Returns"] | null;
    error: { code?: string; message: string } | null;
  }>;
}
