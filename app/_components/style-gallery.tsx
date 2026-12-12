import { Plus } from "lucide-react";
import { presets, styles, type VideoStyle } from "../_lib/editor-data";
import { Carousel } from "./carousel";
import { StyleCard } from "./style-card";

type SelectionProps = { selected?: VideoStyle; onSelect: (style: VideoStyle) => void };
type GalleryProps = SelectionProps & {
  activePreset?: string;
  onPreset: (preset: (typeof presets)[number]) => void;
  onViewAll: () => void;
};

function styleCards(scope: string, { selected, onSelect }: SelectionProps) {
  return styles.map((item) => <StyleCard key={item.id} id={`${scope}-style-${item.id}`} item={item} selected={selected?.id === item.id} onChoose={() => onSelect(item)} />);
}

export function Gallery({ activePreset, onPreset, onViewAll, selected, onSelect }: GalleryProps) {
  return (
    <div id="style-gallery" className="relative mx-auto flex w-full max-w-[968px] shrink-0 flex-col gap-5 pb-6 md:gap-8 md:px-4 md:pb-10">
      <Carousel id="templates" kind="templates">
        {presets.map((preset) => {
          const Icon = preset.icon;
          return <button id={`template-${preset.id}`} key={preset.id} type="button" title={preset.title} aria-pressed={activePreset === preset.title} onClick={() => onPreset(preset)} className="group/preset flex h-[72px] md:h-[70px] w-full flex-col justify-between rounded-2xl border border-line bg-canvas px-3 pt-3 pb-2.5 text-left text-[13px] font-medium hover:bg-surface ring-brand ring-offset-2 ring-offset-canvas aria-pressed:ring-2">
            <span className="flex w-full items-center justify-between gap-1"><Icon size={14} /><Plus className="text-muted md:opacity-0 group-hover/preset:opacity-100 group-focus-visible/preset:opacity-100" size={13} /></span>
            <span className="w-full truncate md:hidden">{preset.mobileTitle}</span><span className="hidden w-full truncate md:block">{preset.title}</span>
          </button>;
        })}
      </Carousel>
      <section id="styles-section" aria-labelledby="styles-heading">
        <div className="mb-2 flex h-5 items-center justify-between pr-4 pl-[18px] text-muted md:px-0">
          <h2 id="styles-heading" className="text-sm font-medium">Styles</h2>
          <button id="view-all-styles" type="button" className="hidden text-[13px] hover:text-ink hover:underline md:inline" onClick={onViewAll}>View all</button>
        </div>
        <Carousel id="styles" kind="styles">{styleCards("gallery", { selected, onSelect })}</Carousel>
      </section>
    </div>
  );
}

export function AllStyles(props: SelectionProps) {
  return <div id="styles-grid" role="group" aria-label="All video styles" className="grid grid-cols-2 gap-3 pb-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">{styleCards("all", props)}</div>;
}
