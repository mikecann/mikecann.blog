// Capture mode for flow tests: where screenshots go and how the manifest the
// review page reads is put together. No Playwright test imports here, so the
// global setup and teardown can use it too.
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/** Set FLOW_CAPTURE_DIR to save a screenshot at every step. */
export const captureDir = process.env.FLOW_CAPTURE_DIR
  ? path.resolve(process.env.FLOW_CAPTURE_DIR)
  : undefined;

/** One screenshot, in the format the review page reads. */
export type ManifestImage = {
  file: string;
  scenario: string;
  step: number;
  title: string;
  caption: string;
  viewport: string;
  width: number;
  height: number;
};

// Each test writes its own part, named after its flow and device, so parallel
// workers never share a file and a retry overwrites its failed attempt.
const partsDir = (dir: string) => path.join(dir, ".manifest-parts");

export async function writeManifestPart(dir: string, name: string, images: ManifestImage[]) {
  await mkdir(partsDir(dir), { recursive: true });
  await writeFile(path.join(partsDir(dir), `${name}.json`), JSON.stringify(images));
}

/** Clears the last capture so removed screens don't linger. */
export async function clearCapture(dir: string) {
  await mkdir(dir, { recursive: true });
  for (const file of await readdir(dir)) {
    if (file.endsWith(".png") || file === "manifest.json") await rm(path.join(dir, file));
  }
  await rm(partsDir(dir), { recursive: true, force: true });
}

const viewportOrder = ["desktop", "mobile"];

/** Merges every part into manifest.json, ordered by scenario, viewport, step. */
export async function writeManifest(dir: string, baseURL: string) {
  const parts = await readdir(partsDir(dir)).catch(() => []);
  const images: ManifestImage[] = [];
  for (const part of parts) {
    const json = await readFile(path.join(partsDir(dir), part), "utf8");
    images.push(...(JSON.parse(json) as ManifestImage[]));
  }
  images.sort(
    (a, b) =>
      a.scenario.localeCompare(b.scenario) ||
      viewportOrder.indexOf(a.viewport) - viewportOrder.indexOf(b.viewport) ||
      a.step - b.step,
  );
  await writeFile(
    path.join(dir, "manifest.json"),
    `${JSON.stringify({ generatedAt: new Date().toISOString(), baseURL, images }, null, 2)}\n`,
  );
  await rm(partsDir(dir), { recursive: true, force: true });
  console.log(`\n${images.length} screens saved to ${dir}`);
}
