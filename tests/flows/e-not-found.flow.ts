import { expect, flow } from "./flow";
import { offline } from "./site";

flow("E", "A reader follows a dead or old link", async ({ page, step }) => {
  await offline(page);
  const missing = await page.goto("/posts/zzzz-not-a-real-post");
  await step(
    "E-01-not-found",
    "Page not found",
    "A link to a post that doesn't exist gets the 404 page, which suggests posts instead.",
    async () => {
      expect(missing?.status()).toBe(404);
      await expect(page.getByRole("heading", { name: "Page Not Found" })).toBeVisible();
      await expect(page.locator('a[href="/posts/hello-convex"]')).toBeVisible();
    },
  );

  await page.goto("/old/mikebot");
  await step(
    "E-02-found-it",
    "Found it",
    "A missing URL that matches just one post goes straight to it.",
    async () => {
      await expect(page).toHaveURL("/posts/mikebot-the-virtual-me");
      await expect(
        page.getByRole("heading", { level: 1, name: "Mikebot - The Virtual Me" }),
      ).toBeVisible();
    },
  );

  const old = await page.request.get("/misc/1000000-views?utm_source=flows", { maxRedirects: 0 });
  expect(old.status()).toBe(308);
  expect(old.headers().location).toMatch(/\/posts\/1000000-views\?utm_source=flows$/);
  await page.goto("/misc/1000000-views");
  await step(
    "E-03-old-wordpress-url",
    "An old WordPress URL",
    "A WordPress-era link redirects to the post, keeping its query string.",
    async () => {
      await expect(page).toHaveURL("/posts/1000000-views");
      await expect(
        page.getByRole("heading", { level: 1, name: "1,000,000 Views!!" }),
      ).toBeVisible();
    },
  );
});
