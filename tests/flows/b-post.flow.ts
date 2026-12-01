import { expect, flow } from "./flow";
import { offline, readHalfway, subscribePrompt } from "./site";

flow("B", "A reader reads a post and follows one of its tags", async ({ page, step }) => {
  await offline(page);
  const response = await page.goto("/posts/hello-convex");
  await step("B-01-post", "A post", "A reader opens Hello Convex from a link.", async () => {
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Hello Convex" })).toBeVisible();
    await expect(page.getByText("Developer Experience Engineer")).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      "https://mikecann.blog/posts/hello-convex",
    );
  });

  const signup = page.locator("#subscribe");
  await signup.scrollIntoViewIfNeeded();
  await step(
    "B-02-end-of-post",
    "The end of the post",
    "At the end: the signup form for new posts by email.",
    async () => {
      await expect(signup.getByRole("button", { name: "Subscribe" })).toBeVisible();
    },
  );

  await page.getByRole("link", { name: "convex", exact: true }).first().click();
  await step(
    "B-03-tag-page",
    "The convex tag",
    "They tap the convex tag and get every post with it, this one included.",
    async () => {
      await expect(page).toHaveURL("/tags/convex");
      await expect(page.getByRole("heading", { level: 1, name: "convex" })).toBeVisible();
      await expect(page.locator('a[href="/posts/hello-convex"]')).toBeVisible();
    },
  );

  await page.goto("/tags");
  await step("B-04-all-tags", "All the tags", "The Tags page lists every tag.", async () => {
    await expect(page.locator('a[href="/tags/convex"]').first()).toBeVisible();
  });

  await page.clock.install();
  await page.goto("/posts/mikebot-the-virtual-me");
  await readHalfway(page);
  await step(
    "B-05-asked-halfway",
    "Asked to subscribe",
    "Halfway through a longer post, a small prompt offers new posts by email.",
    async () => {
      await expect(subscribePrompt(page)).toBeVisible();
    },
  );
});
