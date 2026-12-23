// Prepares the GPU in a thread of its own. See `startGpu`.
import { prepareGpu } from "./macos-gpu";

let prepared: ReturnType<typeof prepareGpu>;
try {
  prepared = prepareGpu();
} catch (error) {
  console.error(error);
}
postMessage(prepared);
