import { expect, flow } from "./flow";
import { offline } from "./site";

flow("F", "A feed reader fetches the RSS feed", async ({ page, step }) => {
  await offline(page);
  const feed = await page.request.get("/rss.xml");
  const xml = await feed.text();
  const firstLink = /<item>[\s\S]*?<link>(?:<!\[CDATA\[)?([^<\]]+)/.exec(xml)?.[1];

  // Chromium downloads a feed rather than showing it, so the screenshot shows its start as text
  await page.setContent(`<pre style="white-space: pre-wrap; font-size: 12px"></pre>`);
  await page.locator("pre").evaluate((pre, text) => (pre.textContent = text), xml.slice(0, 3000));
  await step(
    "F-01-feed",
    "The feed",
    "The RSS feed (linked from the sidebar) lists the posts.",
    async () => {
      expect(feed.status()).toBe(200);
      expect(feed.headers()["content-type"]).toMatch(/xml/);
      expect(xml).toContain("<rss");
      expect((xml.match(/<item>/g) ?? []).length).toBeGreaterThan(10);
      expect(firstLink).toMatch(/^https:\/\/mikecann\.blog\/posts\//);
    },
  );

  const post = await page.request.get(new URL(firstLink!).pathname);
  expect(post.status()).toBe(200);
});
