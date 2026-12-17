import { expect, test } from "./flow";
import { offline } from "./site";

test("returning from sign-in keeps the comment box in view while the article grows", async ({
  page,
}) => {
  await offline(page);
  await page.goto("/posts/i-think-ive-always-been-a-builder#comments");
  const composer = page.locator("#comments textarea");
  await expect(composer).toBeInViewport();

  // Simulate a group of thumbnails loading above the anchor in a browser
  // that doesn't adjust the scroll position for us.
  await page.evaluate(() => {
    document.documentElement.style.overflowAnchor = "none";
    document.querySelector<HTMLElement>(".markdown-content")!.style.paddingBottom = "1400px";
  });
  await expect(composer).toBeInViewport();

  await page.keyboard.press("Home");
  await expect(composer).not.toBeInViewport();
  await page.evaluate(async () => {
    document.querySelector<HTMLElement>(".markdown-content")!.style.paddingBottom = "2000px";
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expect(composer).not.toBeInViewport();
});
