"use client";

import { ArrowLeft, Check, ChevronDown, Clapperboard, ImageUp, LoaderCircle, Play, RotateCcw, Trash2, Upload, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { styles as builtInStyles, type VideoStyle } from "../_lib/editor-data";
import {
  checkOwnFile, createOwnFromFile, createOwnFromLink, defaultOwnName, failureOffersUpload, failureText, linkLooksValid, makingLine, MAX_OWN_NAME, normalizeLink,
  OWN_ACCEPT, ownLimit, ownLimitsLine, ownStateOf, ownToVideoStyle, removeOwnStyle, retryOwnStyle, siteOfLink, type OwnStyle,
} from "../_lib/own-styles";
import { TemplateError } from "../_lib/team-templates";
import { libraryOf } from "../_lib/templates";
import { ModalSurface } from "./dialog";
import { Menu } from "./menu";
import type { OwnStylesState } from "./use-own-styles";
import type { TemplatesState } from "./use-templates";

type PickerProps = {
  // Null while signed out: the library works, making an own style asks to sign up first.
  userId: string | undefined;
  templates: TemplatesState;
  own: OwnStylesState;
  selected?: VideoStyle;
  // A style, or undefined for "Chosen for you".
  onApply: (style: VideoStyle | undefined) => void;
  onClose: () => void;
  onNeedLogin: () => void;
};

type Draft = { kind: "file"; file: File } | { kind: "link"; url: string };
type Job = { kind: "upload"; fraction: number } | { kind: "link"; site: string };
type Card = { id: string; label: string; poster: string; clip: string; yours: boolean };

const INDUSTRY_KEY = "airveek-industry";
const dropzone = "flex w-full items-center justify-center gap-3 rounded-2xl border border-dashed border-stone-300 bg-surface p-4 text-center max-md:h-[68px] max-md:justify-start max-md:text-left md:h-[210px] md:flex-col";
const field = "h-11 w-full md:h-10 rounded-lg border border-line bg-white px-3 text-base outline-none focus:outline-2 focus:outline-ink md:text-sm";
const filterButton = "flex h-11 w-full md:h-10 items-center justify-between gap-2 rounded-lg border border-line bg-white px-3 text-left text-sm hover:bg-surface aria-expanded:border-ink";

function savedIndustry(): string {
  try {
    return window.localStorage.getItem(INDUSTRY_KEY) ?? "";
  } catch {
    return "";
  }
}

export function StylePicker({ userId, templates, own, selected, onApply, onClose, onNeedLogin }: PickerProps) {
  const [industry, setIndustry] = useState(savedIndustry);
  const [category, setCategory] = useState("");
  const [pick, setPick] = useState<string | null>(selected?.id ?? null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [name, setName] = useState("");
  const [job, setJob] = useState<Job | null>(null);
  const [notice, setNotice] = useState<{ text: string; upload: boolean } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [dismissedFailure, setDismissedFailure] = useState<string | null>(null);
  const awaiting = useRef<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const list = templates.list;
  const limit = ownLimit(own.styles);
  const busy = job !== null;
  const signedIn = userId !== undefined;
  const nicheNames = useMemo(() => new Map(list.niches.map((item) => [item.id, item])), [list.niches]);
  // A remembered industry that no longer exists is "All industries".
  const industryId = industry !== "" && nicheNames.has(industry) ? industry : "";
  const categoryId = category !== "" && list.categories.some((item) => item.id === category) ? category : "";

  useEffect(() => () => abort.current?.abort(), []);

  // A style just made from this picker is chosen as soon as the list has it.
  useEffect(() => {
    const wanted = awaiting.current;
    const made = wanted ? own.styles.find((item) => item.id === wanted) : undefined;
    if (!made) return;
    awaiting.current = null;
    setPick(made.slug);
  }, [own.styles]);

  const ownBySlug = useMemo(() => new Map(own.styles.map((item) => [item.slug, item])), [own.styles]);
  const cards = useMemo<Card[]>(() => {
    const unfiltered = industryId === "" && categoryId === "";
    const yours = unfiltered ? own.styles.filter((item) => item.ready).map((item): Card => ({ id: item.slug, label: item.name, poster: item.poster ?? "", clip: item.loop ?? "", yours: true })) : [];
    const library = libraryOf(list, industryId, categoryId).map((item): Card => ({ id: item.id, label: item.label, poster: item.poster, clip: item.clip, yours: false }));
    // The built-in styles have no industry or category, so they show under "All" only.
    const builtIn = unfiltered ? builtInStyles.map((item): Card => ({ id: item.id, label: item.label, poster: item.poster, clip: item.clip, yours: false })) : [];
    return [...yours, ...library, ...builtIn];
  }, [list, industryId, categoryId, own.styles]);

  const pickedStyle = useMemo<VideoStyle | undefined>(() => {
    if (pick === null) return undefined;
    const mine = ownBySlug.get(pick);
    if (mine) return ownStateOf(mine) === "failed" ? undefined : ownToVideoStyle(mine);
    const found = builtInStyles.find((item) => item.id === pick) ?? list.templates.find((item) => item.id === pick);
    return found ?? (selected?.id === pick ? selected : undefined);
  }, [pick, ownBySlug, list.templates, selected]);

  // A link that failed shows its notice in the drop zone until the creator removes that style or dismisses the notice.
  const failedLink = own.styles.find((item) => ownStateOf(item) === "failed" && failureOffersUpload(item.run?.failCode ?? null) && item.id !== dismissedFailure);

  function chooseIndustry(id: string) {
    setIndustry(id);
    try {
      window.localStorage.setItem(INDUSTRY_KEY, id);
    } catch {
      // The choice just isn't remembered.
    }
  }

  function takeFile(file: File | undefined) {
    if (!file || busy || limit.disabled) return;
    const problem = checkOwnFile(file);
    if (problem) {
      setNotice({ text: problem, upload: false });
      return;
    }
    setNotice(null);
    setDismissedFailure(failedLink?.id ?? null);
    setDraft({ kind: "file", file });
    setName(defaultOwnName(own.styles));
  }

  function takeLink() {
    if (busy || limit.disabled || !linkLooksValid(normalizeLink(link))) return;
    setNotice(null);
    setDismissedFailure(failedLink?.id ?? null);
    setDraft({ kind: "link", url: normalizeLink(link) });
    setName(defaultOwnName(own.styles));
  }

  function openFilePicker() {
    fileInput.current?.click();
  }

  // "Upload the file instead": a style whose link failed is put away, and the file picker opens.
  function uploadInstead() {
    const gone = failedLink;
    setNotice(null);
    openFilePicker();
    if (gone && userId) {
      setDismissedFailure(gone.id);
      void removeOwnStyle(userId, gone.id).then(() => { own.forget(gone.id); own.refresh(); }, () => undefined);
    }
  }

  async function make() {
    if (!draft || !userId || busy) return;
    const trimmed = name.trim();
    if (!trimmed || [...trimmed].length > MAX_OWN_NAME) {
      setNotice({ text: `Give it a name of 1 to ${MAX_OWN_NAME} characters.`, upload: false });
      return;
    }
    setNotice(null);
    const controller = new AbortController();
    abort.current = controller;
    setJob(draft.kind === "link" ? { kind: "link", site: siteOfLink(draft.url) } : { kind: "upload", fraction: 0 });
    try {
      const id = draft.kind === "link"
        ? await createOwnFromLink(userId, trimmed, draft.url)
        : await createOwnFromFile(userId, { name: trimmed, file: draft.file }, (fraction) => setJob({ kind: "upload", fraction }), controller.signal);
      awaiting.current = id;
      setDraft(null);
      setLink("");
      own.refresh();
    } catch (failure) {
      if (!controller.signal.aborted) {
        const code = failure instanceof TemplateError ? failure.code : "";
        setNotice({ text: failure instanceof Error ? failure.message : "Something went wrong. Try again.", upload: draft.kind === "link" && code === "link_not_video" });
        // The style may exist as a draft whose upload did not finish; the list shows it, and it can be removed.
        own.refresh();
        if (draft.kind === "link") setDraft(null);
      }
    } finally {
      abort.current = null;
      setJob(null);
    }
  }

  function cancelDraft() {
    abort.current?.abort();
    setDraft(null);
    setJob(null);
    setNotice(null);
  }

  async function retry(style: OwnStyle) {
    if (!userId) return;
    setNotice(null);
    try {
      await retryOwnStyle(userId, style.id);
      own.refresh();
    } catch (failure) {
      setNotice({ text: failure instanceof Error ? failure.message : "Something went wrong. Try again.", upload: false });
    }
  }

  async function remove(style: OwnStyle) {
    if (!userId) return;
    setRemoving(null);
    try {
      await removeOwnStyle(userId, style.id);
      own.forget(style.id);
      if (pick === style.slug) setPick(null);
      own.refresh();
    } catch (failure) {
      setNotice({ text: failure instanceof Error ? failure.message : "Something went wrong. Try again.", upload: false });
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    takeFile(event.dataTransfer.files[0]);
  }

  function togglePreview(id: string) {
    setPreviewId((current) => (current === id ? null : id));
  }

  function choose(id: string) {
    setPick((current) => (current === id ? null : id));
  }

  const nicheItems = [{ id: "", name: "All industries" }, ...list.niches];
  const categoryItems = [{ id: "", name: "All styles" }, ...list.categories];
  const industryLabel = nicheItems.find((item) => item.id === industryId)?.name ?? "All industries";
  const categoryLabel = categoryItems.find((item) => item.id === categoryId)?.name ?? "All styles";
  const moves = industryId ? nicheNames.get(industryId)?.moves : "";

  return (
    <ModalSurface id="style-picker" labelledBy="style-picker-title" onClose={onClose}
      className="h-[min(720px,calc(100dvh-2rem))] w-[min(calc(100%-2rem),1080px)] flex-col overflow-hidden! p-0 shadow-[0_16px_70px_#0002] open:flex max-md:inset-0 max-md:m-0! max-md:h-dvh max-md:max-h-none max-md:w-full max-md:rounded-none!">
      <div className="flex shrink-0 items-center gap-3 px-5 pt-5 pb-3 md:justify-between md:px-6">
        <h2 id="style-picker-title" className="text-lg font-medium tracking-[-0.02em] max-md:order-2">Choose a style</h2>
        <button id="style-picker-close" type="button" aria-label="Close" onClick={onClose} className="relative grid size-11 shrink-0 place-items-center rounded-full border border-line hover:bg-surface max-md:order-1">
          <ArrowLeft aria-hidden="true" size={18} className="md:hidden" /><X aria-hidden="true" size={18} className="max-md:hidden" />
        </button>
      </div>

      <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto px-5 pb-4 md:grid-cols-[300px_minmax(0,1fr)] md:gap-6 md:overflow-hidden md:px-6">
        <section id="style-own" aria-label="Your own style" className="flex min-w-0 flex-col gap-3 md:overflow-y-auto md:pb-2">
          {!signedIn ? (
            <div className={dropzone}>
              <Upload aria-hidden="true" size={22} className="shrink-0" />
              <div>
                <p className="text-sm font-medium">Make a style from your own video</p>
                <button id="style-own-login" type="button" onClick={onNeedLogin} className="mt-1.5 text-[13px] font-medium underline">Sign up to try it</button>
              </div>
            </div>
          ) : (
            <>
              {failedLink && !draft && !busy && !notice && (
                <OwnNotice text={failureText(failedLink.run?.failCode ?? null, failedLink.run?.site ?? null)} onUpload={uploadInstead} />
              )}
              {notice && <OwnNotice text={notice.text} onUpload={notice.upload ? uploadInstead : undefined} />}
              {draft ? (
                <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-3">
                  <p className="truncate text-[13px] text-muted">{draft.kind === "file" ? draft.file.name : `Link from ${siteOfLink(draft.url)}`}</p>
                  <div>
                    <label htmlFor="style-own-name" className="mb-1.5 block text-[13px] font-medium">Name this style</label>
                    <input id="style-own-name" value={name} maxLength={MAX_OWN_NAME} disabled={busy} autoComplete="off" onChange={(event) => setName(event.currentTarget.value)} className={field} />
                  </div>
                  {job?.kind === "upload" && (
                    <div id="style-own-progress" role="progressbar" aria-label="Uploading" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(job.fraction * 100)}>
                      <div className="h-2 overflow-hidden rounded-full bg-white"><div className="h-full rounded-full bg-brand-ink transition-[width] motion-reduce:transition-none" style={{ width: `${Math.round(job.fraction * 100)}%` }} /></div>
                      <p className="mt-1.5 text-xs text-muted">{job.fraction >= 1 ? "Starting your style…" : `Uploading… ${Math.round(job.fraction * 100)}%`}</p>
                    </div>
                  )}
                  {job?.kind === "link" && (
                    <p role="status" className="flex items-center gap-2 text-xs text-muted"><LoaderCircle aria-hidden="true" size={14} className="animate-spin motion-reduce:animate-none" />Getting the video from {job.site}…</p>
                  )}
                  <div className="flex gap-2">
                    <button id="style-own-make" type="button" disabled={busy} onClick={() => void make()} className="inline-flex h-11 flex-1 items-center justify-center rounded-full bg-ink px-4 text-[13px] font-medium text-white hover:bg-stone-700 disabled:opacity-50">Make my style</button>
                    <button id="style-own-cancel" type="button" onClick={cancelDraft} className="inline-flex h-11 items-center justify-center rounded-full bg-white px-4 text-[13px] font-medium hover:bg-line">Cancel</button>
                  </div>
                  <p className="text-xs text-muted">About 5 minutes. Only you can use it.</p>
                </div>
              ) : (
                <>
                  <button id="style-own-upload" type="button" disabled={limit.disabled} onClick={openFilePicker}
                    onDragOver={(event) => { if (!limit.disabled && event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true); } }}
                    onDragLeave={() => setDragging(false)} onDrop={onDrop}
                    className={`${dropzone} ${dragging ? "border-ink bg-white" : "hover:bg-stone-100"} disabled:cursor-not-allowed disabled:opacity-60`}>
                    <ImageUp aria-hidden="true" size={24} className="shrink-0 text-stone-700 md:size-7" />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium md:text-base">{limit.disabled ? limit.text : "Upload a video or image"}</span>
                      {!limit.disabled && <span className="mt-0.5 block text-xs text-muted max-md:hidden">We copy its editing style: fonts, captions, graphics and pace.</span>}
                      {!limit.disabled && <span className="block text-xs text-muted md:hidden">We copy its editing style.</span>}
                    </span>
                  </button>
                  <div>
                    <label htmlFor="style-own-link" className="mb-1.5 block text-[13px] font-medium">Or paste a link (Reels, TikTok, Shorts, YouTube)</label>
                    <div className="flex gap-2">
                      <input id="style-own-link" type="url" inputMode="url" value={link} placeholder="Paste a video link here" disabled={limit.disabled} autoComplete="off" autoCapitalize="none" spellCheck={false}
                        onChange={(event) => setLink(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); takeLink(); } }} className={`${field} min-w-0 flex-1`} />
                      <button id="style-own-link-go" type="button" disabled={limit.disabled || !linkLooksValid(normalizeLink(link))} onClick={takeLink}
                        className="inline-flex h-11 shrink-0 items-center justify-center rounded-full bg-ink px-4 text-[13px] font-medium text-white hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-40 md:h-10">Use link</button>
                    </div>
                    <p className="mt-1.5 text-xs text-muted max-md:hidden">About 5 minutes. Only you can use it.</p>
                  </div>
                </>
              )}
              <input id="style-own-file" hidden ref={fileInput} type="file" accept={OWN_ACCEPT} onChange={(event) => { takeFile(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />

              {own.status === "error" && <p role="alert" className="text-[13px] text-muted">Couldn’t load your styles. <button id="style-own-retry-load" type="button" className="underline hover:text-ink" onClick={own.refresh}>Try again</button></p>}
              {own.styles.length > 0 && (
                <div>
                  <h3 className="mb-2 text-[13px] font-medium">My styles</h3>
                  <ul id="style-own-list" className="flex flex-col gap-2">
                    {own.styles.map((item) => (
                      <OwnRow key={item.id} item={item} picked={pick === item.slug} confirming={removing === item.id}
                        onPick={() => choose(item.slug)} onRetry={() => void retry(item)} onAskRemove={() => (ownStateOf(item) === "failed" ? void remove(item) : setRemoving(item.id))}
                        onKeep={() => setRemoving(null)} onRemove={() => void remove(item)} />
                    ))}
                  </ul>
                </div>
              )}
              <p id="style-own-limits" className="text-xs text-muted">{ownLimitsLine(own.styles.length)}</p>
            </>
          )}
        </section>

        <section id="style-library" aria-label="Style library" className="flex min-w-0 flex-col gap-3 md:overflow-y-auto md:pb-2">
          <div className="grid grid-cols-2 gap-2 md:gap-2.5">
            <Menu id="style-industry" triggerId="style-filter-industry" label={`Industry: ${industryLabel}`} title="Industry" triggerClass={filterButton}
              trigger={<><span className="truncate">{industryLabel}</span><ChevronDown aria-hidden="true" size={16} className="shrink-0" /></>}
              items={nicheItems.map((item) => ({ id: `industry-${item.id || "all"}`, label: item.name, checked: item.id === industryId, onSelect: () => chooseIndustry(item.id) }))} />
            <Menu id="style-category" triggerId="style-filter-style" label={`Style: ${categoryLabel}`} title="Style" align="end" triggerClass={filterButton}
              trigger={<><span className="truncate">{categoryLabel}</span><ChevronDown aria-hidden="true" size={16} className="shrink-0" /></>}
              items={categoryItems.map((item) => ({ id: `category-${item.id || "all"}`, label: item.name, checked: item.id === categoryId, onSelect: () => setCategory(item.id) }))} />
          </div>
          {moves && <p id="style-industry-moves" className="-mt-1 text-xs text-muted">{moves}</p>}
          {templates.status === "loading" && cards.length === 0 && (
            <ul aria-hidden="true" className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 4 }, (_, index) => <li key={index} className="aspect-[9/16] animate-pulse rounded-2xl bg-surface motion-reduce:animate-none" />)}</ul>
          )}
          {templates.status === "error" && <p role="status" className="text-[13px] text-muted">Couldn’t load more styles. <button id="style-library-retry" type="button" className="underline hover:text-ink" onClick={templates.retry}>Try again</button></p>}
          {cards.length === 0 && templates.status !== "loading" && <p id="style-library-empty" className="py-8 text-center text-sm text-muted">No styles here yet. Try All styles.</p>}
          {cards.length > 0 && (
            <ul id="style-library-grid" className="grid grid-cols-2 gap-x-3 gap-y-4 md:grid-cols-4">
              {cards.map((card) => (
                <li key={card.id} className="min-w-0">
                  <LibraryCard card={card} picked={pick === card.id} previewing={previewId === card.id}
                    onHover={(on) => setPreviewId((current) => (on ? card.id : current === card.id ? null : current))} onToggle={() => togglePreview(card.id)} onChoose={() => choose(card.id)} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-5 py-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6 md:py-4">
        <button id="style-picker-clear" type="button" onClick={() => onApply(undefined)} className="inline-flex h-11 items-center justify-center rounded-full border border-line bg-white px-6 text-sm font-medium hover:bg-surface max-md:flex-1">Clear</button>
        <button id="style-picker-apply" type="button" disabled={!pickedStyle} onClick={() => onApply(pickedStyle)}
          className="inline-flex h-11 items-center justify-center rounded-full bg-brand px-6 text-sm font-medium text-brand-ink hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-surface disabled:text-[#a1a09b] max-md:flex-1">Apply</button>
      </div>
    </ModalSurface>
  );
}

function OwnNotice({ text, onUpload }: { text: string; onUpload?: () => void }) {
  return (
    <div id="style-own-notice" role="alert" className="rounded-2xl bg-red-50 p-3 text-[13px] leading-5 text-red-800">
      <p>{text}</p>
      {onUpload && <button id="style-own-fallback" type="button" onClick={onUpload} className="mt-2 inline-flex h-11 items-center rounded-full bg-white px-4 text-[13px] font-medium text-ink hover:bg-stone-100">Upload the file</button>}
    </div>
  );
}

// One of the creator's styles: a button to pick it (when it is ready or being made), its state, and the actions it allows.
function OwnRow({ item, picked, confirming, onPick, onRetry, onAskRemove, onKeep, onRemove }: {
  item: OwnStyle; picked: boolean; confirming: boolean; onPick: () => void; onRetry: () => void; onAskRemove: () => void; onKeep: () => void; onRemove: () => void;
}) {
  const state = ownStateOf(item);
  const failure = failureText(item.run?.failCode ?? null, item.run?.site ?? null);
  const thumb = (
    <span className="relative grid h-14 w-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-stone-200 text-muted">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {item.poster ? <img src={item.poster} alt="" width={44} height={56} loading="lazy" draggable={false} className="size-full object-cover" /> : <Clapperboard aria-hidden="true" size={16} />}
      {state === "making" && <span className="absolute inset-0 grid place-items-center bg-black/35"><LoaderCircle aria-hidden="true" size={16} className="animate-spin text-white motion-reduce:animate-none" /></span>}
      {state === "failed" && <span aria-hidden="true" className="absolute top-1 right-1 size-2 rounded-full bg-red-600" />}
    </span>
  );
  return (
    <li className={`rounded-xl border bg-white p-2 ${picked ? "border-brand-ink ring-1 ring-brand-ink" : "border-line"}`}>
      <div className="flex items-start gap-2.5">
        {state === "failed" ? thumb : (
          <button id={`own-style-${item.id}`} type="button" aria-pressed={picked} aria-label={`Use ${item.name}`} onClick={onPick} className="shrink-0 rounded-lg outline-offset-2">{thumb}</button>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{item.name}</p>
          <p className={`text-xs leading-4 ${state === "failed" ? "text-red-700" : "text-muted"}`}>
            {state === "making" ? makingLine(item) : state === "ready" ? "Ready. Use it on any video." : failureOffersUpload(item.run?.failCode ?? null) ? "Couldn’t get the video." : failure}
          </p>
          {state === "making" && <p className="text-xs leading-4 text-muted">about 5 min</p>}
          {confirming ? (
            <p className="-ml-2 mt-0.5 flex flex-wrap items-center gap-x-1 text-xs">
              <span className="pl-2">Remove this style?</span>
              <button id={`own-style-remove-yes-${item.id}`} type="button" onClick={onRemove} className="inline-flex h-11 items-center px-2 font-medium text-red-700 underline">Remove</button>
              <button id={`own-style-remove-no-${item.id}`} type="button" onClick={onKeep} className="inline-flex h-11 items-center px-2 underline">Keep</button>
            </p>
          ) : (
            <p className="-ml-2 mt-0.5 flex flex-wrap items-center gap-x-1 text-xs">
              {state === "failed" && item.canRetry && (
                <button id={`own-style-retry-${item.id}`} type="button" onClick={onRetry} className="inline-flex h-11 items-center gap-1 px-2 font-medium underline"><RotateCcw aria-hidden="true" size={12} />Try again</button>
              )}
              <button id={`own-style-remove-${item.id}`} type="button" onClick={onAskRemove} className="inline-flex h-11 items-center gap-1 px-2 text-muted underline hover:text-ink"><Trash2 aria-hidden="true" size={12} />Remove</button>
            </p>
          )}
        </div>
        {picked && <Check aria-hidden="true" size={16} className="mt-1 shrink-0 text-brand-ink" />}
      </div>
    </li>
  );
}

// A library card. A mouse hover plays the loop; on a touch screen one tap previews it and the button under it picks it.
// Only one card has a video at a time, and its address is set only while it is previewed.
function LibraryCard({ card, picked, previewing, onHover, onToggle, onChoose }: {
  card: Card; picked: boolean; previewing: boolean; onHover: (on: boolean) => void; onToggle: () => void; onChoose: () => void;
}) {
  const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return (
    <div onPointerEnter={(event) => { if (event.pointerType === "mouse" && !reduced()) onHover(true); }}
      onPointerLeave={(event) => { if (event.pointerType === "mouse") onHover(false); }}>
      <div className="group/card relative">
        <button id={`style-card-${card.id}`} type="button" aria-pressed={picked} aria-label={card.label}
          onClick={() => { if (window.matchMedia("(pointer: coarse)").matches) onToggle(); else onChoose(); }}
          className={`relative block aspect-[9/16] w-full overflow-hidden rounded-2xl bg-surface outline-offset-2 ${picked ? "ring-2 ring-brand ring-offset-2" : previewing ? "ring-2 ring-stone-300 ring-offset-2" : ""}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {card.poster ? <img src={card.poster} alt="" width={180} height={320} loading="lazy" draggable={false} className="size-full object-cover" /> : <span className="grid size-full place-items-center bg-linear-to-br from-surface to-line p-3 text-center text-sm font-medium text-muted">{card.label}</span>}
          {previewing && card.clip && <video aria-hidden="true" src={card.clip} poster={card.poster || undefined} muted autoPlay loop playsInline preload="none" className="absolute inset-0 size-full object-cover" />}
          {card.yours && <span className="absolute top-2 left-2 rounded-full bg-ink px-2 py-0.5 text-[11px] font-medium text-white">Yours</span>}
          {previewing && <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[11px] text-white"><Play aria-hidden="true" size={9} className="fill-white" />preview</span>}
        </button>
        <button id={`style-use-${card.id}`} type="button" onClick={onChoose}
          className={`absolute inset-x-2 bottom-2 flex h-11 items-center justify-center rounded-full bg-brand px-3 text-[13px] font-medium whitespace-nowrap text-brand-ink hover:bg-brand-hover focus-visible:opacity-100 ${previewing || picked ? "opacity-100" : "opacity-0 group-focus-within/card:opacity-100 group-hover/card:opacity-100 pointer-coarse:group-hover/card:opacity-0"}`}>
          {picked ? "Selected" : "Use this style"}
        </button>
      </div>
      <p className="mt-1.5 truncate text-[13px]">{card.label}</p>
    </div>
  );
}
