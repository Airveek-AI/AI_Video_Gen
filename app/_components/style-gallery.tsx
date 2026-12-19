import { useState } from "react";
import { presets, styles, type VideoStyle } from "../_lib/editor-data";
import { libraryOf } from "../_lib/templates";
import { Carousel } from "./carousel";
import { StyleCard } from "./style-card";
import type { TemplatesState } from "./use-templates";

type SelectionProps = { selected?: VideoStyle; onSelect: (style: VideoStyle) => void; templates: TemplatesState };
type GalleryProps = SelectionProps & {
  activePreset?: string;
  onPreset: (preset: (typeof presets)[number]) => void;
  onViewAll: () => void;
};

// Built-in styles show under "All" only; an industry (or, before the team sets any, a category) shows the templates in it, most used first.
function styleCards(scope: string, { selected, onSelect, templates }: SelectionProps, filter: string, byIndustry: boolean) {
  const items = filter === "" ? [...styles, ...libraryOf(templates.list, "", "")] : libraryOf(templates.list, byIndustry ? filter : "", byIndustry ? "" : filter);
  return items.map((item) => <StyleCard key={item.id} id={`${scope}-style-${item.id}`} item={item} selected={selected?.id === item.id} onChoose={() => onSelect(item)} />);
}

// The chips are the industries; a deployment whose templates have none yet shows the style categories instead.
function FilterChips({ scope, templates, value, onChange }: { scope: string; templates: TemplatesState; value: string; onChange: (id: string) => void }) {
  const { niches, categories } = templates.list;
  const options = niches.length > 0 ? niches : categories;
  if (options.length === 0) return null;
  const chip = "h-8 shrink-0 rounded-full border border-line px-3 text-[13px] whitespace-nowrap ring-brand hover:bg-surface aria-pressed:bg-ink aria-pressed:text-white aria-pressed:ring-0";
  return (
    <div id={`${scope}-style-categories`} role="group" aria-label={niches.length > 0 ? "Industries" : "Style categories"} className="mb-3 flex gap-2 overflow-x-auto pr-4 pl-[18px] [scrollbar-width:none] md:px-0 [&::-webkit-scrollbar]:hidden">
      <button id={`${scope}-category-all`} type="button" aria-pressed={value === ""} className={chip} onClick={() => onChange("")}>All</button>
      {options.map((item) => <button id={`${scope}-category-${item.id}`} key={item.id} type="button" aria-pressed={value === item.id} className={chip} onClick={() => onChange(item.id)}>{item.name}</button>)}
    </div>
  );
}

// Shown under the cards while the team templates load, or when they could not be loaded.
function TemplatesNote({ templates, scope }: { templates: TemplatesState; scope: string }) {
  if (templates.status === "loading") return <p id={`${scope}-templates-loading`} role="status" className="px-[18px] pt-3 text-[13px] text-muted md:px-0">Loading more styles…</p>;
  if (templates.status === "error") {
    return <p id={`${scope}-templates-error`} role="status" className="px-[18px] pt-3 text-[13px] text-muted md:px-0">Couldn’t load more styles. <button id={`${scope}-templates-retry`} type="button" className="underline hover:text-ink" onClick={templates.retry}>Try again</button></p>;
  }
  return null;
}

export function Gallery({ activePreset, onPreset, onViewAll, selected, onSelect, templates }: GalleryProps) {
  const [filter, setFilter] = useState("");
  const byIndustry = templates.list.niches.length > 0;
  return (
    <div id="style-gallery" className="relative mx-auto flex w-full max-w-[968px] shrink-0 flex-col gap-5 pb-6 md:gap-14 md:px-4 md:pb-10">
      <div role="group" aria-label="Start from a template" className="flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:flex-wrap md:justify-center md:overflow-visible md:px-0 md:pt-4 [&::-webkit-scrollbar]:hidden">
        {presets.map((preset) => {
          const Icon = preset.icon;
          return (
            <button id={`template-${preset.id}`} key={preset.id} type="button" title={preset.title} aria-pressed={activePreset === preset.title} onClick={() => onPreset(preset)} className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-line bg-white px-3.5 text-[13px] whitespace-nowrap ring-brand hover:bg-surface aria-pressed:ring-2">
              <Icon aria-hidden="true" size={14} className="shrink-0" />
              <span className="md:hidden">{preset.mobileTitle}</span><span className="hidden md:inline">{preset.title}</span>
            </button>
          );
        })}
      </div>
      <section id="styles-section" aria-labelledby="styles-heading">
        <div className="mb-2 flex h-5 items-center justify-between pr-4 pl-[18px] text-muted md:px-0">
          <h2 id="styles-heading" className="text-sm font-medium">Or start from a style</h2>
          <button id="view-all-styles" type="button" className="hidden text-[13px] hover:text-ink hover:underline md:inline" onClick={onViewAll}>View all</button>
        </div>
        <FilterChips scope="gallery" templates={templates} value={filter} onChange={setFilter} />
        <Carousel key={filter} id="styles" kind="styles">{styleCards("gallery", { selected, onSelect, templates }, filter, byIndustry)}</Carousel>
        <TemplatesNote templates={templates} scope="gallery" />
      </section>
    </div>
  );
}
