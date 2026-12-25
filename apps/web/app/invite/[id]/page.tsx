import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { acceptInviteInputSchema } from "@repo/shared";
import { AuthCard } from "@/components/account/AuthCard";
import { AcceptInviteForm } from "@/components/invite/AcceptInviteForm";
import { Button, buttonClasses } from "@/components/ui";
import { INVITE_COPY } from "@/lib/copy/invite";
import { currentInvitee, loadMyOpenInvites } from "@/lib/invite/load";
import { createClient } from "@/lib/supabase/server";
import { signOutOfInvite } from "./actions";

export const instant = false;

export const metadata: Metadata = {
  title: "Invitation",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * `/invite/<id>` (spec 010 AC 10), the end of both invite emails. Root host and tenant hosts alike (the proxy
 * leaves it alone). The invite is read only through `my_open_invites()`, which returns the caller's own open,
 * sent, unexpired invites for their VERIFIED email: an invite that is not theirs, or not usable, looks the
 * same as one that does not exist, so nothing leaks to a stranger. The action re-checks everything.
 */
export default async function InvitePage({ params }: PageProps<"/invite/[id]">) {
  await connection();
  const { id } = await params;
  const supabase = await createClient();
  const me = await currentInvitee(supabase);

  if (!me) {
    const c = INVITE_COPY.signedOut;
    return (
      <AuthCard eyebrow={INVITE_COPY.accept.eyebrow} title={c.title}>
        <p className="text-body text-ink-muted">{c.body}</p>
        <Link href="/" className={buttonClasses({ size: "block" })}>
          {c.action}
        </Link>
      </AuthCard>
    );
  }

  const invites = await loadMyOpenInvites(supabase);
  if (!invites) throw new Error("Could not load the invitation");
  const idCheck = acceptInviteInputSchema.shape.invite_id.safeParse(id);
  const invite = idCheck.success ? invites.find((i) => i.id === id.toLowerCase()) : undefined;

  if (!invite) {
    const c = INVITE_COPY.refused;
    return (
      <AuthCard eyebrow={INVITE_COPY.accept.eyebrow} title={c.title}>
        <div role="alert" className="space-y-2">
          <p className="text-body text-ink-muted">{c.body}</p>
          <p className="text-body font-medium text-ink">{c.signedInAs(me.email)}</p>
        </div>
        <form action={signOutOfInvite} className="space-y-3">
          <input type="hidden" name="invite_id" value={idCheck.success ? id : ""} />
          <Button type="submit" size="block">
            {c.signOut}
          </Button>
          <Link href="/" className={buttonClasses({ variant: "outline", size: "block" })}>
            {c.home}
          </Link>
        </form>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      eyebrow={INVITE_COPY.accept.eyebrow}
      title={INVITE_COPY.accept.title(invite.tenant_name)}
    >
      <AcceptInviteForm
        inviteId={invite.id}
        restaurant={invite.tenant_name}
        email={me.email}
        needsPassword={me.needsPassword}
      />
    </AuthCard>
  );
}
