// Live preview switches. Pure apart from the two reads of the browser in `liveDevice`.
// The live player runs on a separate sandbox origin (the static folder `sandbox/`, deployed as its own site).
// Unset origin: the editor plays the preview video, exactly as before.

// The one switch for phones. Phones keep the preview video until the live player has passed real iPhone and Android tests.
export const LIVE_ON_PHONES = false;

export type LiveDevice = "laptop" | "phone";

// "https://abc.example.com/ignored" -> "https://abc.example.com". Only https, or http on this machine for development.
export function cleanOrigin(value: string | undefined | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export const sandboxOrigin = (): string | null => cleanOrigin(process.env.NEXT_PUBLIC_LIVE_SANDBOX_ORIGIN);

// The public media address (the same one the template pictures use): the shared library lives under it, in public/live-lib/<code>/
// (the player, the runtime, fonts and airveek-live.mjs) and public/live-sfx/<sounds>/ (sound effects and music). Without it the live player is off.
// "https://cdn.example/media/" -> "https://cdn.example/media"
export function cleanBase(value: string | undefined | null): string | null {
  if (!value) return null;
  const origin = cleanOrigin(value);
  if (!origin) return null;
  return `${origin}${new URL(value.trim()).pathname.replace(/\/+$/, "")}`;
}
export const libraryBase = (): string | null => cleanBase(process.env.NEXT_PUBLIC_TEMPLATE_MEDIA_URL);

// The two library folders of a pack's `lib`, each ending in "/" (the same rule as `libraryUrls` of airveek-live.mjs in the library).
export function libraryUrls(base: string, lib: { code: string; sounds: string }): { code: string; sounds: string } {
  const root = base.replace(/\/+$/, "");
  return { code: `${root}/public/live-lib/${lib.code}/`, sounds: `${root}/public/live-sfx/${lib.sounds}/` };
}

// Chrome, Edge, Brave, Opera and Arc (all Chromium) on a computer. Safari and Firefox keep the preview video until the live player has
// passed real-device tests there. Pure: the user agent (and the brand list, where the browser has one) come in as arguments.
export function chromiumDesktop(userAgent: string, brands: readonly string[] = []): boolean {
  if (/Firefox|FxiOS|CriOS|EdgiOS|OPiOS|Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)) return false;
  if (brands.some((brand) => /Chromium/i.test(brand))) return true;
  return /\b(Chrome|Chromium)\/\d/.test(userAgent);
}

// A laptop has a mouse and room for the editor and runs a Chromium browser; everything else counts as a phone.
export function liveDevice(): LiveDevice {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "phone";
  const data = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } }).userAgentData;
  const brands = Array.isArray(data?.brands) ? data.brands.map((entry) => entry.brand) : [];
  if (!chromiumDesktop(navigator.userAgent, brands)) return "phone";
  return window.matchMedia("(min-width: 48rem) and (hover: hover) and (pointer: fine)").matches ? "laptop" : "phone";
}

// True when this browser should try the live player for the editor.
export function liveWanted(origin: string | null = sandboxOrigin(), device: LiveDevice = liveDevice(), library: string | null = libraryBase()): boolean {
  return origin !== null && library !== null && (device === "laptop" || LIVE_ON_PHONES);
}
