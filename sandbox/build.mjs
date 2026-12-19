// Builds sandbox/dist for deploy. The committed config.js and vercel.json hold placeholders only; the real origins come from the
// environment, so nothing real is committed. The build refuses when one is missing or not an origin.
//   AIRVEEK_APP_ORIGINS     the editor's origin(s), comma separated: who may embed this page (config.js parents, frame-ancestors)
//   AIRVEEK_MEDIA_ORIGIN    the public media origin (the shared library and the sounds)
//   AIRVEEK_PRIVATE_ORIGIN  the private storage origin the signed footage and picture links point at
// Deploy the dist/ folder itself (it holds its own vercel.json with the headers).
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ENV_NAMES = ["AIRVEEK_APP_ORIGINS", "AIRVEEK_MEDIA_ORIGIN", "AIRVEEK_PRIVATE_ORIGIN"];

// "https://a.example/x" -> "https://a.example"; only https (http on this machine for a local build); anything else is null.
export function cleanOrigin(value) {
  try {
    const url = new URL(String(value).trim());
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** Reads and checks the environment: { apps: [origin], media, priv }, or { problems: [text] }. */
export function readEnv(env) {
  const problems = [];
  const apps = String(env.AIRVEEK_APP_ORIGINS ?? "").split(",").map((item) => item.trim()).filter(Boolean).map((item) => cleanOrigin(item));
  if (apps.length === 0) problems.push("AIRVEEK_APP_ORIGINS is not set");
  else if (apps.includes(null)) problems.push("AIRVEEK_APP_ORIGINS has a value that is not an https origin");
  const media = env.AIRVEEK_MEDIA_ORIGIN ? cleanOrigin(env.AIRVEEK_MEDIA_ORIGIN) : null;
  if (!env.AIRVEEK_MEDIA_ORIGIN) problems.push("AIRVEEK_MEDIA_ORIGIN is not set");
  else if (!media) problems.push("AIRVEEK_MEDIA_ORIGIN is not an https origin");
  const priv = env.AIRVEEK_PRIVATE_ORIGIN ? cleanOrigin(env.AIRVEEK_PRIVATE_ORIGIN) : null;
  if (!env.AIRVEEK_PRIVATE_ORIGIN) problems.push("AIRVEEK_PRIVATE_ORIGIN is not set");
  else if (!priv) problems.push("AIRVEEK_PRIVATE_ORIGIN is not an https origin");
  return problems.length > 0 ? { problems } : { apps: [...new Set(apps)], media, priv };
}

/** The final config.js and vercel.json texts from the committed templates and the checked environment. */
export function render(configText, vercelText, { apps, media, priv }) {
  const fill = (text) => text.replaceAll("__MEDIA_ORIGIN__", media).replaceAll("__PRIVATE_ORIGIN__", priv);
  const config = fill(configText).replace('"__APP_ORIGINS__"', apps.map((origin) => JSON.stringify(origin)).join(", "));
  const vercel = fill(vercelText).replaceAll("__APP_ORIGINS__", apps.join(" "));
  if (/__[A-Z_]+__/.test(config) || /__[A-Z_]+__/.test(vercel)) throw new Error("a placeholder is left");
  JSON.parse(vercel);
  return { config, vercel };
}

function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const checked = readEnv(process.env);
  if (checked.problems) {
    console.error(`sandbox build refused: ${checked.problems.join("; ")}.`);
    process.exit(1);
  }
  const { config, vercel } = render(readFileSync(join(here, "config.js"), "utf8"), readFileSync(join(here, "vercel.json"), "utf8"), checked);
  const out = join(here, "dist");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out);
  for (const item of ["index.html", "bridge.js", "protocol.js", "sound.js"]) cpSync(join(here, item), join(out, item));
  writeFileSync(join(out, "config.js"), config);
  writeFileSync(join(out, "vercel.json"), vercel);
  console.log("sandbox/dist is ready (deploy the dist folder)");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
