import type { FullConfig } from "@playwright/test";
import { captureDir, writeManifest } from "./capture";

export default async function globalTeardown(config: FullConfig) {
  if (!captureDir) return;
  const baseURL = config.projects[0]?.use.baseURL ?? "";
  await writeManifest(captureDir, baseURL);
}
