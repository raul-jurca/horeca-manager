import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/r/*/pos", "/r/*/manage", "/r/*/login"],
    },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
