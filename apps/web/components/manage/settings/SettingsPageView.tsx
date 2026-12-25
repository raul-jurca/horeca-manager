import { SETTINGS_COPY as C } from "@/lib/copy/manage-settings";
import type { SettingsPageData } from "@/lib/manage/settings";
import { HoursEditor } from "./HoursEditor";
import { MoneyForm } from "./MoneyForm";
import { ProfileForm } from "./ProfileForm";

/** `/manage/settings` (spec 006 AC 6-8): three independent forms, each with its own save and result line. */
export function SettingsPageView({ data }: { data: SettingsPageData }) {
  const slug = data.tenant.slug;
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-title font-semibold text-ink">{C.title}</h1>
        <p className="text-body text-ink-muted">{C.intro}</p>
      </header>
      <ProfileForm
        slug={slug}
        profile={data.profile}
        viewerRole={data.viewerRole}
        isDemo={data.isDemo}
        timezones={data.timezones}
        countries={data.countries}
      />
      <HoursEditor slug={slug} initial={data.hours.week} />
      <MoneyForm slug={slug} money={data.money} />
    </div>
  );
}
