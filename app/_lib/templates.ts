// Team templates for the style gallery. The list is public: airveek_templates_list() is open to anon.
import { getEmailAuth } from "./email-auth.ts";

export type Template = {
  // The style id sent with a video: "t-" and the template's slug.
  id: string;
  label: string;
  category: string;
  version: number;
  poster: string;
  clip: string;
};
export type TemplateCategory = { id: string; name: string };
export type TemplateList = { templates: Template[]; categories: TemplateCategory[] };

export const TEMPLATE_PREFIX = "t-";
const slugPattern = /^[a-z0-9][a-z0-9-]{0,62}$/;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

// The public base for poster and loop keys (a public bucket address, never a secret). Without it, cards show no picture.
const mediaBase = (process.env.NEXT_PUBLIC_TEMPLATE_MEDIA_URL ?? "").replace(/\/+$/, "");

export function mediaUrl(key: unknown, base = mediaBase): string {
  if (typeof key !== "string" || !base || key.includes("..") || key.startsWith("/")) return "";
  const root = base.replace(/\/+$/, "");
  return root.startsWith("https://") || root.startsWith("http://localhost") ? `${root}/${key.split("/").map(encodeURIComponent).join("/")}` : "";
}

// Rows that are not well formed are dropped, so one bad template never hides the rest.
export function parseTemplates(value: unknown, base = mediaBase): TemplateList {
  if (!isRecord(value) || !Array.isArray(value.templates) || !Array.isArray(value.categories)) throw new Error("Couldn’t load templates.");
  const categories = value.categories.flatMap((item): TemplateCategory[] =>
    isRecord(item) && typeof item.id === "string" && typeof item.name === "string" ? [{ id: item.id, name: item.name }] : []);
  const templates = value.templates.flatMap((item): Template[] => {
    if (!isRecord(item) || typeof item.slug !== "string" || !slugPattern.test(item.slug) || typeof item.name !== "string" || !item.name.trim()
      || typeof item.category !== "string" || typeof item.version !== "number" || !Number.isSafeInteger(item.version) || item.version < 1) return [];
    return [{
      id: item.slug.startsWith(TEMPLATE_PREFIX) ? item.slug : `${TEMPLATE_PREFIX}${item.slug}`, label: item.name, category: item.category, version: item.version,
      poster: mediaUrl(item.poster, base), clip: mediaUrl(item.loop, base),
    }];
  });
  return { templates, categories };
}

export async function loadTemplates(): Promise<TemplateList> {
  const client = getEmailAuth();
  if (!client) throw new Error("Templates are not available on this deployment yet.");
  const { data, error } = await client.rpc("airveek_templates_list");
  if (error) throw new Error("Couldn’t load templates.");
  return parseTemplates(data);
}
