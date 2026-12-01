import { expect, flow } from "./flow";
import { hydrated, offline, readHalfway, subscribePrompt } from "./site";

flow("D", "A reader signs up for new-post emails", async ({ page, step }) => {
  const signups = await offline(page);
  await page.goto("/");
  await page
    .locator("nav[aria-label=Main]:visible")
    .getByRole("link", { name: /^Subscribe/ })
    .click();
  await expect(page).toHaveURL("/subscribe");
  await step(
    "D-01-subscribe-page",
    "Subscribe page",
    "From the sidebar's Subscribe link: what they'll get, and the form.",
    async () => {
      await expect(
        page.getByRole("heading", { level: 1, name: "Get new posts by email" }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Subscribe" })).toBeVisible();
    },
  );

  await hydrated(page.getByLabel("Email address"));
  await page.getByLabel("Email address").fill("reader@example.com");
  await page.getByRole("button", { name: "Subscribe" }).click();
  await step(
    "D-02-check-your-inbox",
    "Check your inbox",
    "They're asked to confirm by email (the signup endpoint is stubbed, so no email goes).",
    async () => {
      await expect(page.getByRole("status")).toHaveText(
        "Thanks! Check your inbox to confirm your subscription.",
      );
      await expect(page.getByRole("button", { name: "Subscribe" })).toBeHidden();
      expect(signups).toEqual([
        { email: "reader@example.com", source: "subscribe-page", website: "" },
      ]);
    },
  );

  // The same reading that brings up the prompt for everyone else (B-05)
  await page.clock.install();
  await page.goto("/posts/mikebot-the-virtual-me");
  await readHalfway(page);
  await step(
    "D-03-no-prompt-after",
    "No more asking",
    "Having signed up, they're not asked again halfway through a post.",
    async () => {
      await expect(
        page.getByRole("heading", { level: 1, name: "Mikebot - The Virtual Me" }),
      ).toBeVisible();
      await expect(subscribePrompt(page)).toHaveCount(0);
    },
  );
});
