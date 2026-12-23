import { NOINDEX_ROUTES, PUBLIC_ROUTES, SITE_URL } from "../src/lib/site";
import { expect, test } from "./test";

const address = (path: string) => (path === "/" ? SITE_URL : `${SITE_URL}${path}`);

test.describe("Search and sharing", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "laptop", "the HTML is the same at every size"));

  test("every page names itself, with its own title and description", async ({ page }) => {
    const seen = new Set<string>();
    for (const path of PUBLIC_ROUTES) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      const meta = (name: string) => page.locator(`meta[name="${name}"], meta[property="${name}"]`).first().getAttribute("content");
      const title = await page.title();
      const description = (await meta("description")) ?? "";
      expect.soft(title, path).toMatch(/Earlyout/);
      expect.soft(title.length, `${path} title length`).toBeLessThanOrEqual(65);
      expect.soft(description.length, `${path} description length`).toBeGreaterThan(50);
      expect.soft(description.length, `${path} description length`).toBeLessThanOrEqual(160);
      const levels = await page.locator("h1, h2, h3, h4").evaluateAll((all) => all.map((h) => Number(h.tagName[1])));
      expect.soft(levels.every((l, i) => i === 0 || l - levels[i - 1] <= 1), `${path} skips a heading level: ${levels}`).toBe(true);
      expect.soft(seen.has(title) || seen.has(description), `${path} repeats another page`).toBe(false);
      seen.add(title).add(description);
      expect.soft(await page.locator('link[rel="canonical"]').getAttribute("href"), path).toBe(address(path));
      expect.soft(await meta("og:url"), path).toBe(address(path));
      expect.soft(await meta("og:title"), path).toBe(title);
      expect.soft(await meta("og:image"), path).toContain(`${SITE_URL}/opengraph-image`);
      expect.soft(await meta("twitter:image"), path).toContain(`${SITE_URL}/opengraph-image`);
      expect.soft(await meta("robots"), path).toBe(NOINDEX_ROUTES.includes(path) ? "noindex, follow" : "index, follow");
      await expect.soft(page.locator("h1"), path).toHaveCount(1);
    }
  });

  test("the sitemap lists the public pages only, and robots.txt points to it", async ({ request }) => {
    const listed = [...(await (await request.get("/sitemap.xml")).text()).matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
    expect(listed).toEqual(PUBLIC_ROUTES.filter((p) => !NOINDEX_ROUTES.includes(p)).map(address));
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`);
    expect(robots).toContain("Disallow: /api/");
  });

  test("the home page describes the company to search engines", async ({ page }) => {
    await page.goto("/");
    const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
    expect(data["@graph"].map((x: { "@type": string }) => x["@type"])).toEqual(["Organization", "WebSite"]);
    expect((await page.request.get("/icon-512.png")).status()).toBe(200);
    expect((await page.request.get("/opengraph-image")).headers()["content-type"]).toBe("image/png");
  });

  test("the other addresses forward to the main one, but the API answers on them", async ({ request }) => {
    for (const host of ["www.earlyout.app", "earlyout.vercel.app"]) {
      for (const path of ["/", "/sell", "/docs?a=1"]) {
        const res = await request.get(path, { headers: { host }, maxRedirects: 0 });
        expect(res.status(), host + path).toBe(308);
        expect(res.headers()["location"], host + path).toBe(`${SITE_URL}${path}`);
      }
      expect((await request.get("/api/book", { headers: { host }, maxRedirects: 0 })).status(), host).toBe(200);
    }
  });
});
