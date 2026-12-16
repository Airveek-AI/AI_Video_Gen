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
