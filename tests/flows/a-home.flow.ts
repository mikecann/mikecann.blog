import { expect, flow } from "./flow";
import { offline } from "./site";

flow("A", "A reader lands on the home page and opens a post", async ({ page, step }) => {
  await offline(page);
  await page.goto("/");
  const teasers = page.locator('a[href^="/posts/"]');
  await step(
    "A-01-home",
    "Home page",
    "Someone opens mikecann.blog: the newest posts first, then the archive.",
    async () => {
      await expect(page).toHaveTitle(/mikecann\.blog/);
      expect(await teasers.count()).toBeGreaterThan(10);
      // Newest first: the same post that tops the RSS feed (both list the same posts)
      const rss = await (await page.request.get("/rss.xml")).text();
      const newest = /<item>[\s\S]*?<link>(?:<!\[CDATA\[)?([^<\]]+)/.exec(rss)?.[1];
      await expect(teasers.first()).toHaveAttribute("href", new URL(newest!).pathname);
      await expect(page.getByRole("heading", { name: "Archive" })).toBeVisible();
    },
  );

  const first = teasers.first();
  const href = (await first.getAttribute("href"))!;
  await first.click();
  await step("A-02-newest-post", "The newest post", "They open the newest post.", async () => {
    await expect(page).toHaveURL(href);
    await expect(page.locator("h1").first()).toBeVisible();
    await expect(page).toHaveTitle(/ - mikecann\.blog$/);
  });
});
