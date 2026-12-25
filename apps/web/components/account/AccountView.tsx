import type { ComponentProps, ReactNode } from "react";
import type { MyOpenInvite, Theme } from "@repo/shared";
import { ACCOUNT_COPY } from "@/lib/copy/account";
import { OpenInvites } from "@/components/invite/OpenInvites";
import { Card, Input } from "@/components/ui";
import { DisplayNameForm } from "./DisplayNameForm";
import { PasswordForm } from "./PasswordForm";
import { ThemeForm } from "./ThemeForm";

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <Card as="section" aria-labelledby={id} className="space-y-4">
      <h2 id={id} className="text-heading font-semibold text-ink">
        {title}
      </h2>
      {children}
    </Card>
  );
}

/**
 * The body of "My account" for a restaurant (`/r/[tenant]/account`) and for the platform admin
 * (`/admin/account`). Server Component: it only lays out the client forms. The admin has no display name
 * (it is per restaurant), so `name` is omitted there.
 */
export function AccountView({
  email,
  locked,
  theme,
  name,
  passwordAction,
  themeAction,
  tenantSlug,
  invites = [],
}: {
  email: string;
  locked: boolean;
  theme: Theme;
  name?: { initial: string };
  passwordAction: ComponentProps<typeof PasswordForm>["action"];
  themeAction: ComponentProps<typeof ThemeForm>["action"];
  tenantSlug?: string;
  /** The user's open owner invites (restaurant account page only). */
  invites?: readonly MyOpenInvite[];
}) {
  return (
    <div className="space-y-5">
      <h1 className="text-title font-semibold text-ink">{ACCOUNT_COPY.title}</h1>
      {invites.length > 0 ? (
        <Card>
          <OpenInvites invites={invites} />
        </Card>
      ) : null}
      <Section id="profile-heading" title={ACCOUNT_COPY.profile.title}>
        <Input
          id="account-email"
          label={ACCOUNT_COPY.profile.emailLabel}
          value={email}
          readOnly
          type="email"
          autoComplete="username"
          hint={ACCOUNT_COPY.profile.emailHint}
        />
        {name && tenantSlug ? (
          <DisplayNameForm tenantSlug={tenantSlug} initialName={name.initial} locked={locked} />
        ) : null}
      </Section>
      <Section id="password-heading" title={ACCOUNT_COPY.password.title}>
        <PasswordForm action={passwordAction} tenantSlug={tenantSlug} locked={locked} />
      </Section>
      <Section id="theme-heading" title={ACCOUNT_COPY.theme.title}>
        <ThemeForm action={themeAction} tenantSlug={tenantSlug} current={theme} locked={locked} />
      </Section>
    </div>
  );
}
