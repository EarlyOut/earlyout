import { expect, test } from "@playwright/test";

const bodyBg = () => getComputedStyle(document.body).backgroundColor;

test.describe("Theme", () => {
  test("dark preference paints dark first", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("theme", "dark"));
    await page.goto("/");
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    expect(await page.evaluate(bodyBg)).toBe("rgb(12, 18, 32)");
  });

  test("light canvas is the cool white with the Inter Tight face", async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: "light" });
    const page = await ctx.newPage();
    await page.goto("/");
    expect(await page.evaluate(bodyBg)).toBe("rgb(252, 252, 254)");
    const face = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(face).toMatch(/Inter Tight/);
    await ctx.close();
  });
});
