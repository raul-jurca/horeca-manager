import type { Metadata } from "next";
import { Suspense } from "react";
import { ThemeSetting } from "@/components/account/ThemeSetting";

export const metadata: Metadata = {
  title: { default: "Platform admin", template: "%s · Platform admin" },
  robots: { index: false, follow: false },
};

/** Frame only (plus the signed-in user's theme): the guard is in each page (`requireAdmin`), because /admin/login and /admin/reauth are public. */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex flex-1 flex-col bg-canvas text-ink">
      <Suspense fallback={null}>
        <ThemeSetting />
      </Suspense>
      {children}
    </div>
  );
}
