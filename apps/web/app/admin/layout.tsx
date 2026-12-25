import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Platform admin", template: "%s · Platform admin" },
  robots: { index: false, follow: false },
};

/** Frame only: the guard is in each page (`requireAdmin`), because /admin/login and /admin/reauth are public. */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return <div className="flex flex-1 flex-col bg-canvas text-ink">{children}</div>;
}
