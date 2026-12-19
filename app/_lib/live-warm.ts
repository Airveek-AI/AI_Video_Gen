// Warms the live player's shared files (the player, the runtime) while the browser is idle on the dashboard.
// The files are fetched by the sandbox page itself, hidden, so they sit in the cache under the key the real player will use.
import { libraryBase, liveWanted, sandboxOrigin } from "./live-config.ts";

type Connection = { saveData?: boolean; effectiveType?: string };
let warmed = false;
const WARM_MS = 20_000;

// Not on a data saver or a slow link. Returns true when a warm page was started.
export function warmLivePlayer(): boolean {
  const origin = sandboxOrigin();
  const library = libraryBase();
  if (warmed || !origin || !library || !liveWanted(origin)) return false;
  const connection = (navigator as Navigator & { connection?: Connection }).connection;
  if (connection?.saveData || connection?.effectiveType === "2g" || connection?.effectiveType === "slow-2g") return false;
  warmed = true;
  const frame = document.createElement("iframe");
  frame.src = `${origin}/?warm&lib=${encodeURIComponent(library)}`;
  frame.title = "";
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
  frame.referrerPolicy = "no-referrer";
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none";
  document.body.append(frame);
  window.setTimeout(() => frame.remove(), WARM_MS);
  return true;
}
