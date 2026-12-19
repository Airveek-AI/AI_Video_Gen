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
  // Up to 3 industry ids the team set for it, and how many videos used it (the "suggested" order).
  niches: string[];
  uses: number;
};
export type TemplateCategory = { id: string; name: string };
// An industry (for example "Coaches & experts") and its signature moves, shown as a muted line when it is picked.
export type TemplateNiche = { id: string; name: string; moves: string };
export type TemplateList = { templates: Template[]; categories: TemplateCategory[]; niches: TemplateNiche[] };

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
  const niches = Array.isArray(value.niches) ? value.niches.flatMap((item): TemplateNiche[] =>
    isRecord(item) && typeof item.id === "string" && typeof item.name === "string" ? [{ id: item.id, name: item.name, moves: typeof item.moves === "string" ? item.moves : "" }] : []) : [];
  const templates = value.templates.flatMap((item): Template[] => {
    if (!isRecord(item) || typeof item.slug !== "string" || !slugPattern.test(item.slug) || typeof item.name !== "string" || !item.name.trim()
      || typeof item.category !== "string" || typeof item.version !== "number" || !Number.isSafeInteger(item.version) || item.version < 1) return [];
    return [{
      id: item.slug.startsWith(TEMPLATE_PREFIX) ? item.slug : `${TEMPLATE_PREFIX}${item.slug}`, label: item.name, category: item.category, version: item.version,
      poster: mediaUrl(item.poster, base), clip: mediaUrl(item.loop, base),
      niches: Array.isArray(item.niches) ? item.niches.filter((id): id is string => typeof id === "string") : [],
      uses: typeof item.uses === "number" && Number.isSafeInteger(item.uses) && item.uses > 0 ? item.uses : 0,
    }];
  });
  return { templates, categories, niches };
}

export async function loadTemplates(): Promise<TemplateList> {
  const client = getEmailAuth();
  if (!client) throw new Error("Templates are not available on this deployment yet.");
  const { data, error } = await client.rpc("airveek_templates_list");
  if (error) throw new Error("Couldn’t load templates.");
  return parseTemplates(data);
}

// The library for the style picker and the gallery. An industry shows its templates, and "All" shows every one; the order is
// always the most used first ("suggested"), and templates with the same count keep the order the server sent.
export function libraryOf(list: TemplateList, industry: string, category: string): Template[] {
  return list.templates
    .filter((item) => (industry === "" || item.niches.includes(industry)) && (category === "" || item.category === category))
    .map((item, index) => ({ item, index }))
    .sort((a, b) => b.item.uses - a.item.uses || a.index - b.index)
    .map(({ item }) => item);
}
