// Blog helpers for the flow tests. Every request the page makes that isn't to the local server is
// blocked (as are videos and the activity feed, below), apart from the two the journeys need,
// which are answered here:
// - Algolia search, with SEARCH_POSTS below
// - the newsletter signup (convex/http.ts), which never reaches Convex or Mailchimp
import { expect, test, type Locator, type Page, type Request } from "@playwright/test";

// The build is pointed at these (playwright.flows.config.ts). .invalid names never resolve, so
// even a request that got past the block below couldn't reach a real deployment.
export const FAKE_CONVEX_URL = "https://flow-tests.convex.invalid";
export const FAKE_CONVEX_SITE_URL = "https://flow-tests-site.convex.invalid";
export const SUBSCRIBE_URL = `${FAKE_CONVEX_SITE_URL}/newsletter/subscribe`;

/** Real posts, so the search results link to pages that exist. */
export const SEARCH_POSTS = [
  {
    objectID: "hello-convex",
    slug: "hello-convex",
    title: "Hello Convex",
    coverImage: "./header.jpg",
    createdAt: Date.parse("2024-12-02T07:31:40.000Z"),
  },
  {
    objectID: "mikebot-the-virtual-me",
    slug: "mikebot-the-virtual-me",
    title: "Mikebot - The Virtual Me",
    coverImage: "./header.jpg",
    createdAt: Date.parse("2024-11-12T07:31:40.000Z"),
  },
  {
    objectID: "1000000-views",
    slug: "1000000-views",
    title: "1,000,000 Views!!",
    coverImage: "",
    createdAt: Date.parse("2009-01-01T00:00:00.000Z"),
  },
];

export const device = () => test.info().project.name as "desktop" | "phone";

const isLocal = (url: string) => {
  const { hostname } = new URL(url);
  return hostname === "127.0.0.1" || hostname === "localhost";
};

/** Stubs search and signups and blocks everything else external. Returns the signup requests. */
export async function offline(page: Page) {
  const signups: Record<string, unknown>[] = [];
  // Looping videos in posts keep fetching, so the page never goes quiet for a screenshot
  await page.route(/\.(mp4|webm)(\?|$)/, (route) => route.abort("blockedbyclient"));
  // The Worker would fetch the newest videos and X posts from the internet; the pages already
  // have the ones from build time
  await page.route("**/api/activity", (route) => route.fulfill({ json: { items: [] } }));
  await page.route(
    (url) => !isLocal(url.toString()),
    async (route) => {
      const request = route.request();
      const url = request.url();
      if (/algolia\.(net|io)|algolianet\.com/.test(url) && request.method() === "POST")
        return route.fulfill({ json: searchResponse(request) });
      if (url === SUBSCRIBE_URL && request.method() === "POST") {
        signups.push(JSON.parse(request.postData() ?? "{}") as Record<string, unknown>);
        return route.fulfill({
          json: {
            status: "confirm_email",
            message: "Thanks! Check your inbox to confirm your subscription.",
          },
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      }
      if (request.method() === "OPTIONS")
        return route.fulfill({
          status: 204,
          headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" },
        });
      return route.abort("blockedbyclient");
    },
  );
  return signups;
}

// Algolia's multi-query response: posts whose title has the query in it, or all of them for ""
function searchResponse(request: Request) {
  const body = JSON.parse(request.postData() ?? "{}") as {
    requests?: { query?: string; params?: string }[];
  };
  return {
    results: (body.requests ?? []).map((r) => {
      const query = (
        r.query ??
        new URLSearchParams(r.params ?? "").get("query") ??
        ""
      ).toLowerCase();
      const hits = SEARCH_POSTS.filter(
        (post) => post.title.toLowerCase().includes(query) || post.slug.includes(query),
      );
      return {
        hits,
        nbHits: hits.length,
        page: 0,
        nbPages: 1,
        hitsPerPage: 20,
        processingTimeMS: 1,
        query,
        params: "",
        exhaustiveNbHits: true,
      };
    }),
  };
}

/**
 * Waits for the Astro island holding `inside` to load its JavaScript. Until then it's static HTML:
 * a button does nothing, and a form posts the old-fashioned way.
 */
export async function hydrated(inside: Locator) {
  await expect(inside.page().locator("astro-island", { has: inside }).last()).not.toHaveAttribute(
    "ssr",
    /.*/,
  );
}

/**
 * Reads the open post halfway down for longer than the signup prompt waits (15 s, on a fake
 * clock). Call page.clock.install() before the post loads.
 */
export async function readHalfway(page: Page) {
  await expect(
    page.locator('astro-island[component-export="SubscribePrompt"]'),
  ).not.toHaveAttribute("ssr", /.*/);
  await page.evaluate(() =>
    window.scrollTo(0, (document.documentElement.scrollHeight - window.innerHeight) * 0.6),
  );
  await page.clock.runFor(16_000);
}

/** The "Enjoying this post?" signup prompt that slides in on posts. */
export const subscribePrompt = (page: Page) =>
  page.getByRole("heading", { name: "Enjoying this post?" });

/** Opens the search box from whichever sidebar this screen size shows. */
export async function openSearch(page: Page) {
  const button = page
    .locator("nav[aria-label=Main]:visible")
    .getByRole("button", { name: "Search" });
  await hydrated(button);
  await button.click();
  await expect(page.getByLabel("Search posts")).toBeFocused();
}
