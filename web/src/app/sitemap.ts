import type { MetadataRoute } from "next";
import { NOINDEX_ROUTES, PUBLIC_ROUTES, SITE_URL } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_ROUTES.filter((path) => !NOINDEX_ROUTES.includes(path)).map((path) => ({
    url: `${SITE_URL}${path === "/" ? "" : path}`,
    changeFrequency: path === "/" ? "weekly" : "monthly",
    priority: path === "/" ? 1 : path === "/sell" ? 0.9 : 0.6,
  }));
}
