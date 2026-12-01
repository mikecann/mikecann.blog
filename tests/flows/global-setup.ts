import { captureDir, clearCapture } from "./capture";

export default async function globalSetup() {
  if (captureDir) await clearCapture(captureDir);
}
