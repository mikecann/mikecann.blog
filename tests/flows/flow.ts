// Flow tests: end-to-end tests that walk a user through a journey screen by
// screen. Each `step` is a named test step with its own checks, and in
// capture mode (FLOW_CAPTURE_DIR set) also a screenshot plus a manifest entry
// for the review page. Generic: keep app-specific helpers (fixture setup,
// signing in) in a separate file next to this one.
import { test as base, type Page } from "@playwright/test";
import path from "node:path";
import { captureDir, writeManifestPart, type ManifestImage } from "./capture";

export { expect } from "@playwright/test";

/** The Playwright projects flows run on (see playwright.flows.config.ts). */
export type FlowDevice = "desktop" | "phone";

/** Options each project sets in its `use` block. */
export type FlowOptions = { flowDevice: FlowDevice };

/**
 * Names a screen and checks it. `id` is the screen's stable key, like `C-04`
 * (the file name adds a slug of the title) or `C-04-your-property` (used as
 * the file name as is, so rewording the title doesn't break review history).
 */
export type Step = (
  id: string,
  title: string,
  caption: string,
  check?: () => Promise<void>,
) => Promise<void>;

type FlowFixtures = { flowScenario: string; step: Step };

// The manifest and review page call phone screens "mobile".
const viewportName: Record<FlowDevice, string> = {
  desktop: "desktop",
  phone: "mobile",
};

export function slug(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function fileStem(id: string, title: string) {
  return /^[A-Za-z0-9]+-\d+$/.test(id) ? `${id}-${slug(title)}` : id;
}

/** Waits for the page to stop moving so the screenshot is stable. */
async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // Lets modal, dropdown and toast transitions finish. Spinners loop forever,
  // so only animations that end are waited for. (A fixed waitForTimeout here
  // fails mikecann-lint's no-sleep-in-tests, and guesses wrong on a busy box.)
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}

export const test = base.extend<FlowOptions & FlowFixtures>({
  flowDevice: ["desktop", { option: true }],
  flowScenario: ["", { option: true }],
  step: async ({ page, flowDevice, flowScenario }, provide) => {
    const images: ManifestImage[] = [];
    let stepNumber = 0;

    await provide(async (id, title, caption, check) => {
      const step = ++stepNumber;
      await test.step(`${id}: ${title}`, async () => {
        await check?.();
        if (!captureDir) return;
        await settle(page);
        const suffix = flowDevice === "desktop" ? "" : "-mobile";
        const file = `${fileStem(id, title)}${suffix}.png`;
        await page.screenshot({
          path: path.join(captureDir, file),
          fullPage: true,
        });
        const viewport = page.viewportSize() ?? { width: 0, height: 0 };
        images.push({
          file,
          scenario: flowScenario,
          step,
          title,
          caption,
          viewport: viewportName[flowDevice],
          width: viewport.width,
          height: viewport.height,
        });
      });
    });

    // Written even when empty, so a retry that fails before its first step
    // replaces the earlier attempt's part instead of leaving it behind.
    if (captureDir) await writeManifestPart(captureDir, `${flowScenario}-${flowDevice}`, images);
  },
});

/** What a flow's body gets. */
export type FlowContext = { page: Page; step: Step };
type FlowBody = (flow: FlowContext) => Promise<void>;

/**
 * Declares a flow: one scenario walked from start to finish. It runs once per
 * device project unless `devices` narrows it.
 */
export function flow(
  scenario: string,
  name: string,
  ...args: [body: FlowBody] | [options: { devices: FlowDevice[] }, body: FlowBody]
) {
  const [options, body] = args.length === 1 ? [undefined, args[0]] : args;
  test.describe(() => {
    test.use({ flowScenario: scenario });
    if (options)
      test.skip(
        ({ flowDevice }) => !options.devices.includes(flowDevice),
        `${scenario} only runs on ${options.devices.join(", ")}`,
      );
    test(`${scenario}: ${name}`, async ({ page, step }) => {
      await body({ page, step });
    });
  });
}
