import { expect, flow } from "./flow";
import { SEARCH_POSTS, offline, openSearch } from "./site";

flow("C", "A reader searches for a post", async ({ page, step }) => {
  await offline(page);
  await page.goto("/");
  await openSearch(page);
  const dialog = page.getByRole("dialog", { name: "Search" });
  await step(
    "C-01-search-open",
    "Search",
    "They open search. Before typing, it suggests posts.",
    async () => {
      await expect(dialog.getByRole("link")).toHaveCount(SEARCH_POSTS.length);
      await expect(dialog.getByRole("button", { name: /Ask Mikebot/ })).toBeVisible();
    },
  );

  await page.getByLabel("Search posts").fill("convex");
  await step(
    "C-02-results",
    "Results",
    "They type convex and get the matching posts.",
    async () => {
      await expect(dialog.getByRole("link")).toHaveCount(1);
      await expect(dialog.getByRole("link", { name: /Hello Convex/ })).toBeVisible();
    },
  );

  await page.getByLabel("Search posts").fill("zzzz nothing");
  await step(
    "C-03-no-results",
    "No results",
    "A search with nothing to find says so.",
    async () => {
      await expect(dialog.getByText("No posts matching your query.")).toBeVisible();
    },
  );

  await page.getByLabel("Search posts").fill("convex");
  await dialog.getByRole("link", { name: /Hello Convex/ }).click();
  await step("C-04-opened", "The post", "Tapping a result opens it.", async () => {
    await expect(page).toHaveURL("/posts/hello-convex");
    await expect(page.getByRole("heading", { level: 1, name: "Hello Convex" })).toBeVisible();
  });
});
