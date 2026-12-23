import type { Metadata } from "next";
import { NOINDEX_ROUTES, SITE_NAME, SITE_TAGLINE, type PublicRoute } from "@/lib/site";

/// Search and share details for one page. Each page must name its own address as the
/// canonical one, or search engines treat it as a copy of the page that is named.
export function pageMeta({ path, title, description }: { path: PublicRoute; title: string; description: string }): Metadata {
  const full = title.includes(SITE_NAME) ? title : `${title} · ${SITE_NAME}`;
  // A page's openGraph replaces the site's, so the image has to be named again.
  const image = { url: "/opengraph-image", width: 1200, height: 630, alt: `${SITE_NAME}: ${SITE_TAGLINE}` };
  return {
    title: { absolute: full },
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", url: path, siteName: SITE_NAME, title: full, description, locale: "en_US", images: [image] },
    twitter: { card: "summary_large_image", site: "@earlyout__", title: full, description, images: [image] },
    robots: { index: !NOINDEX_ROUTES.includes(path), follow: true },
  };
}
