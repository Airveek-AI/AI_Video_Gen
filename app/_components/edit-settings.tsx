import { ChevronRight, ImagePlus, SlidersHorizontal, X } from "lucide-react";
import { useRef } from "react";
import { LOGO_TYPES, type SettingKey } from "../_lib/edit-settings";
import type { EditSettingsState } from "./use-edit-settings";

type Row = { key: Exclude<SettingKey, "logo">; id: string; label: string; hint: string };

const rows: Row[] = [
  { key: "captions", id: "captions", label: "Captions", hint: "Words on screen as they are spoken" },
  { key: "graphics", id: "graphics", label: "Motion graphics", hint: "Titles, callouts and animated scenes" },
  { key: "sfx", id: "sfx", label: "Sound effects", hint: "Small sounds that match the motion" },
  { key: "music", id: "music", label: "Music", hint: "A soft track under your voice" },
  { key: "pictures", id: "pictures", label: "Real pictures", hint: "Photos that match what you say" },
];

function Switch({ id, label, on, disabled, onChange }: { id: string; label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button id={id} type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative h-6 w-10 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:cursor-not-allowed ${on ? "bg-brand-ink" : "bg-stone-300"} ${disabled ? "opacity-50" : ""}`}>
      <span aria-hidden="true" className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none ${on ? "translate-x-4" : ""}`} />
    </button>
  );
}

function Line({ label, hint, muted, children }: { label: string; hint?: string; muted?: boolean; children: React.ReactNode }) {
  return (
    <div className={`flex items-center justify-between gap-3 py-2.5 ${muted ? "opacity-60" : ""}`}>
      <div className="min-w-0">
        <p className="text-sm leading-5">{label}</p>
        {hint && <p className="text-xs leading-4 text-muted">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

type PanelProps = {
  // "side" on a laptop, "sheet" on a phone. Element ids of the sheet carry its name, so they never repeat.
  scope: "side" | "sheet";
  state: EditSettingsState;
  styleLabel: string | null;
  onChooseStyle: () => void;
};

// The creator's switches for the next edit. A switch saves at once; the note says when it takes effect.
// The phone's Edit settings button, which opens the settings sheet: in the page header, and in the editor's own bar while editing
// (the header is hidden there). Only one of them is on the page at a time.
export function EditSettingsButton({ open, onOpen, className, size }: { open: boolean; onOpen: () => void; className: string; size: number }) {
  return (
    <button id="open-edit-settings" type="button" aria-label="Edit settings" title="Edit settings" aria-haspopup="dialog" aria-expanded={open} onClick={onOpen} className={className}>
      <SlidersHorizontal aria-hidden="true" size={size} />
    </button>
  );
}

export function EditSettingsPanel({ scope, state, styleLabel, onChooseStyle }: PanelProps) {
  const prefix = scope === "sheet" ? "sheet-" : "";
  const sid = (name: string) => `${prefix}${name}`;
  const picker = useRef<HTMLInputElement>(null);
  const { settings, status } = state;
  const locked = status !== "ready" || settings === null;
  const graphicsOn = settings?.graphics === true;

  return (
    <div id={sid("edit-settings")} className="flex flex-col" aria-busy={status === "loading"}>
      {status === "error" && (
        <div role="alert" className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-xs text-red-700">
          <span>Couldn’t load your settings.</span>
          <button id={sid("edit-settings-retry")} type="button" className="shrink-0 py-1 underline underline-offset-2" onClick={state.retry}>Try again</button>
        </div>
      )}
      <div className="divide-y divide-line">
        {rows.map((row) => (
          <Line key={row.key} label={row.label} hint={row.hint}>
            <Switch id={sid(`setting-${row.id}`)} label={row.label} on={settings?.[row.key] === true} disabled={locked} onChange={(on) => state.toggle(row.key, on)} />
          </Line>
        ))}
        <Line label="Library graphics" hint={graphicsOn ? "Our ready animated objects" : "Turn on motion graphics first"} muted={!graphicsOn}>
          <Switch id={sid("setting-library")} label="Library graphics" on={graphicsOn && settings?.library === true} disabled={locked || !graphicsOn} onChange={(on) => state.toggle("library", on)} />
        </Line>
        <div className="py-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm leading-5">My logo</p>
              <p className="text-xs leading-4 text-muted">{state.hasLogo ? "Used where it fits" : "Add yours to use it"}</p>
            </div>
            <Switch id={sid("setting-logo")} label="My logo" on={state.hasLogo && settings?.logo === true} disabled={locked || !state.hasLogo} onChange={(on) => state.toggle("logo", on)} />
          </div>
          <div className="mt-2 flex items-center gap-2">
            {state.hasLogo && (
              state.logoPreview
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={state.logoPreview} alt="Your logo" width={32} height={32} className="size-8 shrink-0 rounded-md border border-line bg-white object-contain" />
                : <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-md border border-line bg-white text-muted"><ImagePlus size={14} /></span>
            )}
            <button id={sid("logo-upload")} type="button" disabled={locked || state.logoBusy} onClick={() => picker.current?.click()}
              className="inline-flex h-8 items-center rounded-full bg-surface px-3 text-xs font-medium hover:bg-line disabled:opacity-50">
              {state.logoBusy ? "Saving…" : state.hasLogo ? "Replace logo" : "Upload logo"}
            </button>
            {state.hasLogo && (
              <button id={sid("logo-remove")} type="button" disabled={state.logoBusy} onClick={() => void state.dropLogo()} aria-label="Remove logo"
                className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface hover:text-ink disabled:opacity-50"><X aria-hidden="true" size={14} /></button>
            )}
            <input ref={picker} hidden type="file" accept={LOGO_TYPES.join(",")} aria-label="Logo file"
              onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void state.chooseLogo(file); }} />
          </div>
        </div>
        {state.feelLabel && (
          <Line label="Feel" hint={`Vague requests lean to: ${state.feelLabel}`}>
            <button id={sid("settings-feel-reset")} type="button" disabled={state.feelBusy} onClick={() => void state.resetFeel()}
              aria-label={`Reset the feel: ${state.feelLabel}`}
              className="inline-flex h-8 shrink-0 items-center rounded-full bg-surface px-3 text-xs font-medium hover:bg-line disabled:opacity-50">
              {state.feelBusy ? "Resetting…" : "Reset"}
            </button>
          </Line>
        )}
        <button id={sid("setting-style")} type="button" onClick={onChooseStyle} className="flex w-full items-center justify-between gap-3 py-2.5 text-left">
          <span className="min-w-0">
            <span className="block text-sm leading-5">Style</span>
            <span className="block truncate text-xs leading-4 text-muted">{styleLabel ?? "Chosen by the edit"}</span>
          </span>
          <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-muted" />
        </button>
      </div>
      {state.error && <p role="alert" className="mt-2 text-xs text-red-700">{state.error}</p>}
      <p className="mt-3 text-xs leading-4 text-muted">Applies to edits not started yet.</p>
    </div>
  );
}
