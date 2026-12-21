"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { trayKey, type Ask, type DirectOp, type NoteKind, type Target, type TrayItem } from "../_lib/edit-tray";
import { changedRanges, mergeRanges, parentOf, playFrom, type Applied, type GuidePath, type Lane, type Range } from "../_lib/edit-guide";
import {
  addNote, clearSent, isPin, loadNotes, loadSent, noteFromOp, pinAt, retargetNote, saveNotes, saveSent, sentFromReport, sentOf, targetOf, trayOf,
  type Hit, type SentOf, type Note, type NoteAt, type NoteProgress,
} from "../_lib/notes";
import { parseRange, sceneAt, wordsIn, type Scene, type Timeline } from "../_lib/timeline";
import { isActive, TIMELINE_LOAD_TEXT } from "../_lib/video-rules";
import { applyLiveOps, type LiveState } from "../_lib/live-edit";
import { liveWanted } from "../_lib/live-config";
import { parseLivePack, stateOf, type LiveLinks, type LivePack } from "../_lib/live-pack";
import { mayAdoptEarly } from "../_lib/live-ref";

// Jumping to the version while it is still being made, then back when its live preview could not play, looked like the page
// reloading and the change starting over. The editor now stays on the version you edited, shows the progress once, and moves
// to the new version only when its final file is ready.
const SHOW_EARLY = false;
import type { PlayerDriver } from "../_lib/player-driver";
import { getLive, getResult, loadTimeline, type Video } from "../_lib/videos";

// ---------------------------------------------------------------------------------------------------------------------
// The chat editor's state. Call `useChatEditor` once, in `Editor` (editor.tsx), so the composer, the tray and the panels
// all read the same object. Panels get it as a prop (`editor: ChatEditor`).
// ---------------------------------------------------------------------------------------------------------------------

// Why the editor can only look, never change: the version is High quality, a change is already being made, the version
// is too old (the project was dropped) or it was made before the timeline existed.
export type ReadOnlyReason = "high" | "busy" | "expired" | "missing";
// "closed" no editor is open; "loading" the timeline or the link is on its way; "ready" everything can be edited;
// "readonly" see `readOnlyReason`; "empty" there is no timeline for this version; "error" the load failed.
export type EditorStatus = "closed" | "loading" | "ready" | "readonly" | "empty" | "error";
// The selected transcript words a..b (both included; a merged word covers i..to, as in `Word`), and where they came from.
export type Selection = { a: number; b: number; kind: "scene" | "words"; scene: string | null };

// "select" is the editor as before; "comment" (the default) drops a note where the creator clicks the video or drags the timeline.
export type Tool = "select" | "comment";
// The note being written: where it is, what was under the pin, a tag the timeline preset, and the note it rewrites (if any).
// `at` is null only while rewriting a note about the whole video: it stays about the whole video.
export type Draft = { at: NoteAt | null; hit: Hit | null; preset: NoteKind | null; editing: string | null };
export type EditorTab = "notes" | "versions";

export type ChatEditor = {
  /** The version being edited, or null while the editor is closed. Every other field refers to this version. */
  base: Video | null;
  /** "v3": the number shown to the creator for `base`. */
  label: string;
  /** Where the editor is: see EditorStatus. Panels show their own empty or error state from this. */
  status: EditorStatus;
  /** Set when `status` is "readonly" or "empty"; null otherwise. */
  readOnlyReason: ReadOnlyReason | null;
  /** Which notes of the change being made are over, and which one is being worked on. Null when the worker says nothing. */
  progress: NoteProgress | null;
  /** True when nothing may change: status is not "ready", or a change is being made (`busy`). Dim and disable inputs. */
  readOnly: boolean;
  /** Another version of this chat is queued or processing (not the one being edited): the notes wait. The bar shows the worker's step while this is true. */
  busy: boolean;
  /** The version being edited is still being made: its live preview is ready (the engine publishes it before the final render) and
   * the final file is on its way. Notes can be added; Apply waits until it is done. */
  finalPending: boolean;
  /** "making" while `finalPending`; "ready" once the version that was shown early has its final file; null otherwise. */
  final: "making" | "ready" | null;
  /** The id of the version that was adopted while it was still being made, or null. */
  earlyId: string | null;
  /** The plain error text when `status` is "error". */
  error: string;
  /** Loads the timeline again after an error. */
  retry: () => void;
  /** The validated timeline of `base`, or null while loading, missing or failed. Tray ops are checked against it. */
  timeline: Timeline | null;
  /** The strip picture (a JPEG data URL, tiles side by side) of `base`, or null. */
  strip: string | null;
  /** The signed play link of `base` (the full quality file), or null while it loads. Expires after 50 minutes; the player renews it. */
  watch: string | null;
  /** What the player plays: the light preview when this version has one, else the full file. Null while the links load. */
  src: string | null;
  /** True when `src` is the light preview. */
  light: boolean;
  /** The signed link of the one-picture-per-graphic image, or null (older versions). */
  frames: string | null;
  /** True when the play links of this version could not be fetched (and no earlier ones are held). */
  linkFailed: boolean;
  /** The preview failed: play the full file instead (once). */
  fallBackToFull: () => void;
  /** The selection as a transcript word range, or null. Cleared when the base version changes. */
  selection: Selection | null;
  /** The selection as a change target (ready for `ask.target` and `targetLabel`), or null when nothing is selected. */
  target: Target | null;
  /** The scene the selection belongs to or that sits under the playhead when a selection is a word range; null if none. */
  selectedScene: Scene | null;
  /** The notes waiting to be applied. At most 20. Kept in localStorage per version. */
  notes: Note[];
  /** The quick edits of those notes, as rows, for the guide steps that look at what is waiting. */
  tray: TrayItem[];
  /** The tool under the player: Select or Comment. Remembered on this device. */
  tool: Tool;
  setTool: (tool: Tool) => void;
  /** True when a note can be added: the editor is ready and no version is being made. */
  canNote: boolean;
  /** The note being written, or null. */
  draft: Draft | null;
  /** A click on the video at (x, y) in 1080 by 1920 frame units: pauses, drops a pin and opens the draft. */
  pinVideo: (x: number, y: number) => void;
  /** Opens a draft for a range or a moment of the timeline; `preset` is a tag the lane gives it. */
  startDraft: (at: NoteAt, preset?: NoteKind | null) => void;
  cancelDraft: () => void;
  /** Saves the draft as a note (or rewrites the one being edited). Returns a plain reason when it is refused, else null. */
  saveDraft: (input: { text: string; kind: NoteKind; kindBy: "rules" | "user"; asset: string | null; ops: DirectOp[]; quickOff: boolean }) => string | null;
  /** Opens a note to rewrite it. */
  editNote: (id: string) => void;
  removeNote: (id: string) => void;
  /** The note the creator picked in the list or on a pin, or null. */
  selectedNote: string | null;
  /** Seeks to the note, pauses and shows its pin or band. */
  jumpNote: (id: string) => void;
  clearNote: () => void;
  /** Brings a note that was only partly done into the next version's list, mapped to its new time. */
  retryNote: (id: string) => string | null;
  tab: EditorTab;
  setTab: (tab: EditorTab) => void;
  /** The sound effect panel: a cue id, null for "add a sound here", or closed. */
  sfxPanel: { id: string | null } | null;
  openSfx: (id: string | null) => void;
  closeSfx: () => void;
  /** Adds an edit as a guided note, merging by the plan's rules. Returns an error text, or null when it was added. */
  add: (op: DirectOp) => string | null;
  /** Removes the newest note. */
  undo: () => void;
  /** Empties the notes, in memory and in storage. Call it when the base moves on or after Apply. */
  clear: () => void;
  /** True while the video plays. */
  playing: boolean;
  /** The current time in seconds lives in `clock`, so playback does not re-render everything: read it with `useEditorTime(editor)`. */
  clock: TimeStore;
  /** Moves the playhead to `seconds` (clamped to the clip). Pass `fast` while dragging for a quicker, less exact seek. */
  seek: (seconds: number, fast?: boolean) => void;
  /** Play or pause. */
  toggle: () => void;
  pause: () => void;
  /** Plays t0..t1 once, then pauses at t1. */
  playRange: (t0: number, t1: number) => void;
  /** Where the guide is, and the way to move it. Going to a step clears the selection; select after you go. */
  guide: GuidePath;
  go: (path: GuidePath) => void;
  back: () => void;
  /** Which lanes of the timeline glow (the creator is pointing at a card). */
  glow: Lane[];
  setGlow: (lanes: Lane[]) => void;
  /** Adds several edits at once, all or none. Returns the plain reason when one is refused. */
  addAll: (ops: DirectOp[]) => string | null;
  /** At Apply: remembers what was sent and where it sat, and shows the making step. Call it before the notes are cleared. */
  markApplied: (ask: Ask | null, sentNotes?: Note[]) => void;
  /** After a failed change: puts the sent notes back in the list (once) and returns them with the chat box's ask, or null when there is nothing to bring back. */
  restoreApplied: () => { notes: Note[]; ask: Ask | null } | null;
  /** What a failed change can bring back: the notes and ask of the last Apply from this version (kept on this device), or null. */
  sentBack: { notes: Note[]; ask: Ask | null } | null;
  /** What was last sent from this chat editor, or null. */
  applied: Applied | null;
  /** The new version landed: its changed parts (null until its timeline is here, or when this is not a version just made).
   *  `rows[i]` is where the i-th sent note sits in the new version (null: the whole film or not found); the chat box's ask, if any, is last. */
  fresh: { ranges: Range[]; whole: boolean; plain: boolean; rows: (Range | null)[] } | null;
  /** The new version is now the one being edited. Call it just before the editor moves to it. */
  landed: (id: string) => void;
  /** Where the player should start and play by itself (the first change minus 1.5 s), or null. */
  startAt: number | null;
  consumeStart: () => void;
  /** Selects the words a..b and seeks to `at`, or to the first word without it (a drag keeps the playhead where it was let go). Ignored while read-only. */
  selectWords: (a: number, b: number, at?: number) => void;
  /** Selects a scene by id (its whole word range), seeks to its start. Ignored while read-only. */
  selectScene: (id: string) => void;
  /** Clears the selection. */
  clearSelection: () => void;
  /** Opens the editor for a finished version, and puts `?edit=<id>` in the address. */
  open: (id: string) => void;
  /** Closes the editor (the same as the browser's Back after open). The tray and selection are kept for that version. */
  close: () => void;
  /** The id of the version the editor is open for, or null. The URL reader and `open` set it. */
  openId: string | null;
  /** For the URL reader only: sets `openId` from `?edit=` without pushing history. */
  syncId: (id: string | null) => void;
  /** For the players only: the preview video element, the way whichever player is on screen registers its driver (the call returns the way to let it go), and what they report back. */
  videoRef: RefObject<HTMLVideoElement | null>;
  bindDriver: (driver: PlayerDriver) => () => void;
  player: PlayerBind;
  /** The live preview: see LiveView. */
  live: LiveView;
};

// The live preview (plans/live-preview.md): the film drawn in the browser, so quick edits show at once.
// "off": the preview video plays (no sandbox is set up, a phone, a version without a pack, or the live player failed).
// "loading": the pack is on its way. "ready": the live player plays it.
export type LiveView = {
  mode: "off" | "loading" | "ready";
  pack: LivePack | null;
  /** The signed links of the pack (names of timeline.live.keys), renewed every 50 minutes. */
  links: LiveLinks | null;
  /** The poster (frame 0 of the clean footage), shown until the live player is ready. */
  poster: string | null;
  /** The pack with the notes' quick edits applied; null unless `mode` is "ready". */
  state: LiveState | null;
  /** The ids of the notes whose edits all show now. */
  shown: ReadonlySet<string>;
  /** True when a shown edit is drawn approximately (a zoom also nudges the graphics' windows in the final file). */
  approx: boolean;
  /** The live player could not start or lost its way: play the preview video from here on (for this version). */
  fail: () => void;
};

export type PlayerBind = {
  onTime: (seconds: number) => void;
  onPlaying: (playing: boolean) => void;
  /** Asks for a new play link (once the old one expired or failed). */
  renewLink: () => void;
};

export type TimeStore = { get: () => number; subscribe: (listener: () => void) => () => void };

// The playhead time in seconds; re-renders its caller on every change, so use it only in small components.
export function useEditorTime(editor: Pick<ChatEditor, "clock">): number {
  return useSyncExternalStore(editor.clock.subscribe, editor.clock.get, () => 0);
}

function createTimeStore() {
  let value = 0;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    set: (next: number) => {
      if (next === value) return;
      value = next;
      listeners.forEach((listener) => listener());
    },
  };
}

type Loaded = { id: string; round: number; timeline: Timeline | null; strip: string | null; notes: Note[]; failed: string | null };
type Links = { id: string; round: number; watch: string | null; proxy: string | null; frames: string | null; failed: boolean };
// The pack's links and the pack itself, each for one version's one pack (timeline.live.id changes when a newer pack is published).
type LiveSigned = { id: string; liveId: string; links: LiveLinks | null };
type Packed = { key: string; pack: LivePack | null };
// A version adopted while it was still being made: its id and the version it was made from.
type Early = { id: string; parent: string };
const POLL_MS = 3000;
const TIMELINE_TIMEOUT_MS = 20_000;
type Where = { id: string | null; path: GuidePath };
type Sent = SentOf;
type Pick_ = { id: string; sel: Selection | null };
type Keyed<T> = { id: string; value: T };

// The tool is remembered per device. A blocked localStorage still remembers it until the page is closed.
const TOOL_KEY = "airveek-tool";
const toolListeners = new Set<() => void>();
let memoryTool: Tool | null = null;
const readTool = (): Tool => {
  if (memoryTool) return memoryTool;
  try { return localStorage.getItem(TOOL_KEY) === "select" ? "select" : "comment"; } catch { return "comment"; }
};
function writeTool(tool: Tool) {
  memoryTool = tool;
  try { localStorage.setItem(TOOL_KEY, tool); } catch { /* remembered until the page closes */ }
  toolListeners.forEach((notify) => notify());
}
const watchTool = (notify: () => void) => {
  toolListeners.add(notify);
  return () => { toolListeners.delete(notify); };
};
const storage = (): Pick<Storage, "getItem" | "setItem" | "removeItem"> | null => {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
};

const LINK_LIFETIME_MS = 50 * 60 * 1000;
const noNotes: Note[] = [];
const noShown: ReadonlySet<string> = new Set();
const noopSubscribe = () => () => undefined;
const noLanes: Lane[] = [];

type Input = { userId: string | undefined; videos: readonly Video[]; busy: boolean; label: (video: Video) => string };

export function useChatEditor({ userId, videos, busy, label }: Input): ChatEditor {
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(null);
  const pushed = useRef(false);
  const [early, setEarly] = useState<Early | null>(null);
  // A finished version, or the version being made when it was adopted for its live preview (its early timeline had `live`).
  const base = useMemo(() => (openId ? videos.find((video) => video.id === openId && (video.status === "done" || (video.status === "processing" && video.id === early?.id))) ?? null : null), [openId, videos, early]);
  const baseId = base?.id ?? null;
  const baseDone = base?.status === "done";
  const finalPending = base?.status === "processing";
  const [round, setRound] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [links, setLinks] = useState<Links | null>(null);
  const [linkRound, setLinkRound] = useState(0);
  const [pick, setPick] = useState<Pick_ | null>(null);
  const [playing, setPlaying] = useState(false);
  const [where, setWhere] = useState<Where>({ id: null, path: "notes" });
  const [glow, setGlow] = useState<Lane[]>(noLanes);
  const [sent, setSent] = useState<Sent | null>(null);
  // Bumped when the stored copy of the sent notes is written or removed, so `sentBack` reads it again.
  const [sentTick, setSentTick] = useState(0);
  const tool = useSyncExternalStore(watchTool, readTool, (): Tool => "comment");
  const [draftState, setDraftState] = useState<Keyed<Draft> | null>(null);
  const [noteState, setNoteState] = useState<Keyed<string> | null>(null);
  const [tab, setTab] = useState<EditorTab>("notes");
  const [sfxState, setSfxState] = useState<Keyed<{ id: string | null }> | null>(null);
  const [landedId, setLandedId] = useState<string | null>(null);
  const [startedFor, setStartedFor] = useState<string | null>(null);
  const [fullFor, setFullFor] = useState<string | null>(null);
  const stopAt = useRef<number | null>(null);
  const ref = useRef<HTMLVideoElement | null>(null);
  const driver = useRef<PlayerDriver | null>(null);
  const bindDriver = useCallback((next: PlayerDriver) => {
    driver.current = next;
    return () => {
      if (driver.current === next) driver.current = null;
    };
  }, []);
  const [packed, setPacked] = useState<Packed | null>(null);
  const [signed, setSigned] = useState<LiveSigned | null>(null);
  const [liveLost, setLiveLost] = useState<string | null>(null);
  const [skipEarly, setSkipEarly] = useState<string | null>(null);
  const liveOk = useSyncExternalStore(noopSubscribe, liveWanted, () => false);
  const [clock] = useState(() => createTimeStore());

  // The timeline, its strip picture and the saved notes of this version.
  useEffect(() => {
    if (!userId || !baseId) return;
    const controller = new AbortController();
    // A request that hangs ends as an error with Try again, never as a skeleton that loads forever.
    let timedOut = false;
    const timer = window.setTimeout(() => { timedOut = true; controller.abort(); }, TIMELINE_TIMEOUT_MS);
    loadTimeline(userId, baseId, controller.signal).then(({ timeline, strip }) => {
      window.clearTimeout(timer);
      // The same version again (it just finished, or a settings-fix round published a newer pack with another plan): the notes already in
      // memory stay, whatever the plan, and are saved again under the new plan so a reload keeps them too.
      setLoaded((previous) => {
        const kept = previous && previous.id === baseId && previous.timeline && timeline ? previous.notes : null;
        if (kept && kept.length > 0 && timeline && previous && previous.timeline && previous.timeline.plan !== timeline.plan) saveNotes(baseId, timeline.plan, kept, storage());
        return { id: baseId, round, timeline, strip, notes: kept ?? (timeline ? loadNotes(baseId, timeline, storage()) : noNotes), failed: null };
      });
    }, (failure: unknown) => {
      window.clearTimeout(timer);
      if (controller.signal.aborted && !timedOut) return;
      setLoaded({ id: baseId, round, timeline: null, strip: null, notes: noNotes, failed: !timedOut && failure instanceof Error ? failure.message : TIMELINE_LOAD_TEXT });
    });
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [userId, baseId, baseDone, round]);

  // The signed play link of a finished version, renewed a little before it expires.
  useEffect(() => {
    if (!userId || !baseId || !baseDone) return;
    let alive = true;
    getResult(userId, baseId).then((found) => {
      if (alive) setLinks({ id: baseId, round: linkRound, watch: found.watch, proxy: found.proxy, frames: found.frames, failed: false });
    }, () => {
      if (alive) setLinks((previous) => (previous && previous.id === baseId && previous.watch ? previous : { id: baseId, round: linkRound, watch: null, proxy: null, frames: null, failed: true }));
    });
    return () => {
      alive = false;
    };
  }, [userId, baseId, baseDone, linkRound]);
  useEffect(() => {
    if (!baseId) return;
    const timer = window.setTimeout(() => setLinkRound((value) => value + 1), LINK_LIFETIME_MS);
    return () => window.clearTimeout(timer);
  }, [baseId, linkRound]);

  // The live pack's signed links (also while the version is still being made), and the pack itself: a small file, fetched once per pack.
  const liveRefId = loaded && loaded.id === baseId ? loaded.timeline?.live?.id ?? null : null;
  useEffect(() => {
    if (!userId || !baseId || !liveOk || !liveRefId) return;
    let alive = true;
    getLive(userId, baseId).then((links) => {
      if (alive) setSigned({ id: baseId, liveId: liveRefId, links });
    }, () => {
      if (alive) setSigned((previous) => (previous && previous.id === baseId && previous.liveId === liveRefId && previous.links ? previous : { id: baseId, liveId: liveRefId, links: null }));
    });
    return () => {
      alive = false;
    };
  }, [userId, baseId, liveOk, liveRefId, linkRound]);
  const liveSigned = signed && signed.id === baseId && signed.liveId === liveRefId ? signed : null;
  const liveLinks = liveSigned?.links && liveSigned.links.id === liveRefId ? liveSigned.links : null;
  const packKey = baseId && liveRefId ? `${baseId}:${liveRefId}` : null;
  const packLink = liveLinks?.urls["live.json"] ?? null;
  const packedHere = packed !== null && packed.key === packKey;
  useEffect(() => {
    if (!packKey || !packLink || packedHere) return;
    const controller = new AbortController();
    fetch(packLink, { signal: controller.signal, credentials: "omit" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("pack"))))
      .then((raw: unknown) => {
        const pack = parseLivePack(raw);
        setPacked({ key: packKey, pack: pack && pack.id === liveRefId ? pack : null });
      }, () => {
        if (!controller.signal.aborted) setPacked({ key: packKey, pack: null });
      });
    return () => controller.abort();
  }, [packKey, packLink, packedHere, liveRefId]);

  // While the version made from this one is still being rendered, its timeline can already carry the live preview (the engine publishes the
  // pack right after compose). The editor then moves to that version at once ("Showing now · final file on its way"); the final file lands
  // on the same version later, so nothing is swapped under the creator's eyes.
  const childId = useMemo(() => (base && baseDone ? videos.find((video) => video.parent === base.id && video.status === "processing")?.id ?? null : null), [base, baseDone, videos]);
  const parentId = baseId;
  useEffect(() => {
    if (!SHOW_EARLY || !userId || !parentId || !childId || !mayAdoptEarly(childId, skipEarly, liveOk)) return;
    const controller = new AbortController();
    let alive = true;
    let timer = 0;
    const look = () => {
      loadTimeline(userId, childId, controller.signal).then(({ timeline, strip }) => {
        if (!alive) return;
        if (!timeline || !timeline.live) { timer = window.setTimeout(look, POLL_MS); return; }
        setLoaded({ id: childId, round, timeline, strip, notes: loadNotes(childId, timeline, storage()), failed: null });
        setEarly({ id: childId, parent: parentId });
        setLandedId(childId);
        setWhere({ id: childId, path: "ready" });
        setStartedFor(null);
        setOpenId(childId);
        router.replace(`/?edit=${encodeURIComponent(childId)}`, { scroll: false });
      }, () => {
        if (alive && !controller.signal.aborted) timer = window.setTimeout(look, POLL_MS * 2);
      });
    };
    timer = window.setTimeout(look, POLL_MS);
    return () => {
      alive = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [userId, parentId, childId, liveOk, round, router, skipEarly]);

  // A new version starts at 0:00, paused. (One that was shown early and is now done keeps playing.)
  useEffect(() => {
    clock.set(0);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the new video starts paused; the player reports the real state next
    setPlaying(false);
  }, [baseId, clock]);

  const current = loaded && loaded.id === baseId && loaded.round === round ? loaded : null;
  const timeline = current?.timeline ?? null;
  const notes = current?.notes ?? noNotes;
  const tray = useMemo(() => trayOf(notes), [notes]);
  const strip = current?.strip ?? null;
  const mine = links && links.id === baseId ? links : null;
  const watch = mine?.watch ?? null;
  const light = Boolean(mine?.proxy) && fullFor !== baseId;
  const src = mine ? (light ? mine.proxy : mine.watch) : null;
  const frames = mine?.frames ?? null;
  const path: GuidePath = where.id === baseId ? where.path : "notes";
  const selection = pick && pick.id === baseId ? pick.sel : null;

  let status: EditorStatus = "closed";
  let readOnlyReason: ReadOnlyReason | null = null;
  if (base) {
    if (!current) status = "loading";
    else if (current.failed) status = "error";
    else if (!base.changeable && baseDone) { status = "readonly"; readOnlyReason = "expired"; }
    else if (timeline?.editable === false) { status = "readonly"; readOnlyReason = "high"; }
    else if (!timeline) { status = "empty"; readOnlyReason = "missing"; }
    else status = "ready";
  }
  // A version being made that was adopted for its live preview is the one edited: only another version in the making holds the notes back.
  const busyElse = busy && videos.some((video) => isActive(video.status) && video.id !== baseId);
  const readOnly = status !== "ready" || busyElse;
  const shownReason: ReadOnlyReason | null = readOnlyReason ?? (busyElse && status === "ready" ? "busy" : null);

  const duration = timeline?.duration ?? 0;
  const seek = useCallback((seconds: number, fast = false) => {
    stopAt.current = null;
    const player = driver.current;
    const known = player?.duration() ?? null;
    const limit = known ?? duration;
    const at = Math.max(0, Math.min(Number.isFinite(seconds) ? seconds : 0, limit > 0 ? limit : seconds));
    player?.seek(at, fast);
    clock.set(at);
  }, [clock, duration]);

  const toggle = useCallback(() => {
    const player = driver.current;
    if (!player) return;
    stopAt.current = null;
    if (player.paused()) void player.play().catch(() => undefined);
    else player.pause();
  }, []);
  const pause = useCallback(() => {
    stopAt.current = null;
    driver.current?.pause();
  }, []);
  const playRange = useCallback((t0: number, t1: number) => {
    seek(t0);
    stopAt.current = t1;
    void driver.current?.play().catch(() => undefined);
  }, [seek]);

  const target = useMemo<Target | null>(() => {
    if (!selection || !timeline) return null;
    const words = wordsIn(timeline, selection.a, selection.b);
    const scene = selection.scene ? timeline.scenes.find((item) => item.id === selection.scene) ?? null : null;
    const first = words[0];
    const last = words[words.length - 1];
    const t0 = scene ? scene.t0 : first?.t0 ?? 0;
    const t1 = scene ? scene.t1 : last?.t1 ?? t0;
    return {
      kind: selection.kind,
      words: selection.a === selection.b ? String(selection.a) : `${selection.a}-${selection.b}`,
      scene: scene?.id ?? null,
      t0, t1,
    };
  }, [selection, timeline]);

  const selectedScene = useMemo(() => {
    if (!timeline) return null;
    if (selection?.scene) return timeline.scenes.find((item) => item.id === selection.scene) ?? null;
    if (selection && target) return sceneAt(timeline, target.t0);
    return null;
  }, [selection, target, timeline]);

  const pickWords = useCallback((a: number, b: number, at?: number): boolean => {
    if (!baseId || !timeline) return false;
    const low = Math.min(a, b);
    const high = Math.max(a, b);
    const words = wordsIn(timeline, low, high);
    if (words.length === 0) return false;
    setPick({ id: baseId, sel: { a: low, b: high, kind: "words", scene: null } });
    seek(at ?? words[0]!.t0);
    return true;
  }, [baseId, timeline, seek]);
  const pickScene = useCallback((id: string): boolean => {
    if (!baseId || !timeline) return false;
    const scene = timeline.scenes.find((item) => item.id === id);
    const range = scene ? parseRange(scene.words) : null;
    if (!scene || !range) return false;
    setPick({ id: baseId, sel: { a: range.a, b: range.b, kind: "scene", scene: scene.id } });
    seek(scene.t0);
    return true;
  }, [baseId, timeline, seek]);

  const selectWords = useCallback((a: number, b: number, at?: number) => {
    if (!readOnly) pickWords(a, b, at);
  }, [readOnly, pickWords]);
  const selectScene = useCallback((id: string) => {
    if (!readOnly) pickScene(id);
  }, [readOnly, pickScene]);

  const go = useCallback((next: GuidePath) => {
    if (!baseId) return;
    setWhere({ id: baseId, path: next });
    setPick(null);
  }, [baseId]);
  const back = useCallback(() => go(parentOf(path)), [go, path]);

  const clearSelection = useCallback(() => setPick(null), []);

  const setNotes = useCallback((next: Note[]) => {
    if (!baseId || !timeline) return;
    setLoaded((previous) => (previous && previous.id === baseId ? { ...previous, notes: next } : previous));
    saveNotes(baseId, timeline.plan, next, storage());
  }, [baseId, timeline]);

  const canNote = status === "ready" && !busyElse;
  const progress = useMemo(() => (busyElse ? videos.findLast((video) => video.parent !== null && video.status === "processing")?.noteProgress ?? null : null), [busyElse, videos]);
  const draft = draftState && draftState.id === baseId ? draftState.value : null;
  const selectedNote = noteState && noteState.id === baseId && notes.some((note) => note.id === noteState.value) ? noteState.value : null;
  const sfxPanel = sfxState && sfxState.id === baseId ? sfxState.value : null;

  // Guided edits (the helper) come in as notes: quick edits with a tag and a place. They show in the list at once.
  const addAll = useCallback((ops: DirectOp[]): string | null => {
    if (!timeline || readOnly) return "This version can’t be edited right now.";
    let list: Note[] = notes;
    for (const op of ops) {
      const result = addNote(list, noteFromOp(op, timeline), timeline);
      if (result.error !== null) return result.error;
      list = result.notes;
    }
    setNotes(list);
    if (baseId && path !== "notes") setWhere({ id: baseId, path: "notes" });
    return null;
  }, [timeline, readOnly, notes, setNotes, baseId, path]);
  const add = useCallback((op: DirectOp): string | null => addAll([op]), [addAll]);
  const undo = useCallback(() => setNotes(notes.slice(0, -1)), [notes, setNotes]);
  const clear = useCallback(() => setNotes([]), [setNotes]);

  const setDraft = useCallback((value: Draft | null) => {
    if (!baseId) return;
    setDraftState(value ? { id: baseId, value } : null);
    if (value) {
      setTab("notes");
      setWhere((previous) => (previous.id === baseId && previous.path === "notes" ? previous : { id: baseId, path: "notes" }));
    }
  }, [baseId]);
  const cancelDraft = useCallback(() => setDraftState(null), []);
  const startDraft = useCallback((at: NoteAt, preset: NoteKind | null = null) => {
    if (!canNote) return;
    setNoteState(null);
    setDraft({ at, hit: null, preset, editing: null });
  }, [canNote, setDraft]);
  const pinVideo = useCallback((x: number, y: number) => {
    if (!canNote || !timeline) return;
    const player = driver.current;
    player?.pause();
    const t = Math.max(0, Math.min(timeline.duration, player ? player.time() : clock.get()));
    stopAt.current = null;
    clock.set(t);
    const pinned = pinAt(timeline, t, x, y);
    setNoteState(null);
    setDraft({ at: pinned.at, hit: pinned.hit, preset: null, editing: null });
  }, [canNote, timeline, clock, setDraft]);

  const selectNote = useCallback((id: string | null) => {
    if (baseId && id) setNoteState({ id: baseId, value: id });
    else setNoteState(null);
  }, [baseId]);
  const saveDraft = useCallback<ChatEditor["saveDraft"]>((input) => {
    if (!draft || !timeline || readOnly) return "This version can’t be edited right now.";
    const result = addNote(notes, { ...input, at: draft.at, target: targetOf(timeline, draft.at) }, timeline, draft.editing ?? undefined);
    if (result.error !== null) return result.error;
    const made = draft.editing ? result.notes.find((note) => note.id === draft.editing) : result.notes.find((note) => !notes.some((old) => old.id === note.id));
    setNotes(result.notes);
    setDraftState(null);
    selectNote(made?.id ?? null);
    return null;
  }, [draft, timeline, readOnly, notes, setNotes, selectNote]);

  const jumpNote = useCallback((id: string) => {
    const note = notes.find((item) => item.id === id);
    if (!note || !timeline) return;
    selectNote(id);
    stopAt.current = null;
    driver.current?.pause();
    const t = note.at === null ? null : isPin(note.at) ? note.at.t : note.at.t0;
    if (t !== null) seek(t);
  }, [notes, timeline, selectNote, seek]);
  const editNote = useCallback((id: string) => {
    const note = notes.find((item) => item.id === id);
    if (!note || !timeline || readOnly) return;
    jumpNote(id);
    setDraft({ at: note.at, hit: null, preset: note.kindBy === "user" ? note.kind : null, editing: id });
  }, [notes, timeline, readOnly, jumpNote, setDraft]);
  const removeNote = useCallback((id: string) => {
    setNotes(notes.filter((note) => note.id !== id));
    if (draft?.editing === id) setDraftState(null);
  }, [notes, setNotes, draft]);
  const retryNote = useCallback((id: string): string | null => {
    const old = sent?.notes.find((note) => note.id === id);
    if (!old || !timeline || !sent || !sent.before) return "That note isn’t here any more.";
    const result = addNote(notes, retargetNote(old, sent.before, timeline), timeline);
    if (result.error !== null) return result.error;
    setNotes(result.notes);
    setTab("notes");
    if (baseId) setWhere({ id: baseId, path: "notes" });
    return null;
  }, [sent, timeline, notes, setNotes, baseId]);
  const openSfx = useCallback((id: string | null) => {
    if (baseId) setSfxState({ id: baseId, value: { id } });
    setTab("notes");
    // The sound panel lives with the notes: leave the results or the helper (a version being made keeps its own screen).
    setWhere((previous) => (previous.id !== baseId || previous.path === "notes" || previous.path === "making" ? previous : { id: baseId, path: "notes" }));
  }, [baseId]);
  const closeSfx = useCallback(() => setSfxState(null), []);

  // Moving to another version while the editor is open replaces the address, so Back to chat (and the browser's Back) leaves the editor.
  const open = useCallback((id: string) => {
    const already = openId !== null;
    setOpenId(id);
    if (already) {
      router.replace(`/?edit=${encodeURIComponent(id)}`, { scroll: false });
      return;
    }
    pushed.current = true;
    router.push(`/?edit=${encodeURIComponent(id)}`, { scroll: false });
  }, [router, openId]);
  const forgetSent = useCallback(() => {
    setSent(null);
    setLandedId(null);
  }, []);
  const close = useCallback(() => {
    setOpenId(null);
    forgetSent();
    setWhere({ id: null, path: "notes" });
    if (pushed.current) {
      pushed.current = false;
      router.back();
    } else {
      router.replace("/", { scroll: false });
    }
  }, [router, forgetSent]);
  const syncId = useCallback((id: string | null) => {
    setOpenId((previous) => (previous === id ? previous : id));
    if (id === null) forgetSent();
  }, [forgetSent]);

  const player = useMemo<PlayerBind>(() => ({
    onTime: (seconds) => {
      clock.set(seconds);
      const stop = stopAt.current;
      if (stop !== null && seconds >= stop) {
        stopAt.current = null;
        driver.current?.pause();
      }
    },
    onPlaying: setPlaying,
    renewLink: () => setLinkRound((value) => value + 1),
  }), [clock]);

  const markApplied = useCallback((ask: Ask | null, sentNotes?: Note[]) => {
    if (!baseId || !timeline) return;
    const list = sentNotes ?? notes;
    setSent(sentOf(baseId, list, ask, timeline));
    saveSent(baseId, timeline.plan, list, ask, storage());
    setSentTick((value) => value + 1);
    setLandedId(null);
    setWhere({ id: baseId, path: "making" });
    setTab("notes");
  }, [baseId, timeline, notes]);
  const sentBack = useMemo(() => {
    if (!baseId || !timeline) return null;
    const back = sent && sent.from === baseId ? { notes: sent.notes, ask: sent.ask } : loadSent(baseId, timeline, storage());
    return back.notes.length > 0 || back.ask ? back : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sentTick says the stored copy changed
  }, [baseId, timeline, sent, sentTick]);
  const restoreApplied = useCallback(() => {
    if (!baseId || !timeline || !sentBack) return null;
    // Notes added since stay; the sent ones come after them (up to the limit).
    let list: Note[] = notes;
    for (const note of sentBack.notes) {
      const result = addNote(list, { text: note.text, kind: note.kind, kindBy: note.kindBy, at: note.at, target: note.target, asset: note.asset, ops: note.ops, quickOff: note.quickOff }, timeline);
      if (result.error === null) list = result.notes;
    }
    setNotes(list);
    setSent(null);
    clearSent(baseId, storage());
    setSentTick((value) => value + 1);
    setTab("notes");
    setWhere({ id: baseId, path: "notes" });
    return { notes: list, ask: sentBack.ask };
  }, [baseId, timeline, sentBack, notes, setNotes]);
  const landed = useCallback((id: string) => {
    // The change was made: its notes need no bringing back.
    if (sent) clearSent(sent.from, storage());
    setLandedId(id);
    setWhere({ id, path: "ready" });
    setStartedFor(null);
    // The results show on the Notes tab: a creator who left the Versions tab open (the "Open vN" button) still lands on them.
    setTab("notes");
  }, [sent]);

  // Another tab of this editor changed the notes of this version: show its list, so one tab never overwrites the other's notes.
  useEffect(() => {
    if (!baseId || !timeline) return;
    const key = trayKey(baseId);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key && event.key !== null) return;
      const next = loadNotes(baseId, timeline, storage());
      setLoaded((previous) => (previous && previous.id === baseId ? { ...previous, notes: next } : previous));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [baseId, timeline]);

  // ----- the live preview -----
  const livePack = packed !== null && packed.key === packKey ? packed.pack : null;
  const liveFailed = liveSigned !== null && liveSigned.links === null;
  const liveMode: LiveView["mode"] = !liveOk || !liveRefId || liveFailed || liveLost === baseId || (packedHere && !livePack) ? "off" : livePack && liveLinks ? "ready" : "loading";
  const liveShown = useMemo(() => {
    if (liveMode !== "ready" || !livePack) return { state: null, shown: noShown, approx: false };
    const start: LiveState = stateOf(livePack);
    const rows = notes.flatMap((note) => note.ops.map((op) => ({ id: note.id, op })));
    if (!timeline || rows.length === 0) return { state: start, shown: noShown, approx: false };
    const result = applyLiveOps(start, rows.map((row) => row.op), timeline.scenes);
    const done = new Map<string, boolean>();
    rows.forEach((row, at) => done.set(row.id, (done.get(row.id) ?? true) && result.live[at] === true));
    return { state: result.state, shown: new Set([...done].filter((entry) => entry[1]).map((entry) => entry[0])), approx: result.approx && result.live.some(Boolean) };
  }, [liveMode, livePack, notes, timeline]);
  const failLive = useCallback(() => setLiveLost(baseId), [baseId]);
  const live: LiveView = { mode: liveMode, pack: livePack, links: liveLinks, poster: liveLinks?.urls["poster.jpg"] ?? null, state: liveShown.state, shown: liveShown.shown, approx: liveShown.approx, fail: failLive };
  const fresh = useMemo(() => {
    if (!sent || !timeline || !landedId || landedId !== baseId || sent.from === baseId) return null;
    // One row per sent note, then the chat box's ask: where it sits in the new version.
    const before = sent.before;
    // Built from the server's report alone: nothing to compare with, so no ranges to play.
    if (!before) return { ranges: [], whole: true, plain: true, rows: sent.notes.map(() => null) };
    const rowOf = (ops: DirectOp[], ask: Ask | null): Range | null => {
      const found = changedRanges(before, timeline, { ops, ask });
      return found === "whole" ? null : found[0] ?? null;
    };
    const rows = sent.notes.map((note) => (note.ops.length > 0 ? rowOf(note.ops, null) : rowOf([], { text: note.text, target: note.target })));
    if (sent.ask && sent.ask.text.trim()) rows.push(rowOf([], sent.ask));
    const found = changedRanges(before, timeline, { ops: sent.ops, ask: null });
    const aiRanges = rows.filter((row): row is Range => row !== null);
    const ranges = mergeRanges([...(found === "whole" ? [] : found), ...aiRanges], 0.5);
    const whole = ranges.length === 0 && (found === "whole" || rows.some((row) => row === null));
    return { ranges, whole, plain: false, rows };
  }, [sent, timeline, landedId, baseId]);
  // Landing on a version through "Open vN" (the editor was on another version when the change was sent): the notes saved for its parent
  // come back from storage, so the results card is the same as after the automatic landing. With nothing saved (the change was asked from
  // another tab or device), the card is built from the server's report.
  const landedParent = base && landedId === baseId && baseDone ? base.parent : null;
  const landedReport = base?.report ?? null;
  useEffect(() => {
    if (!userId || !landedParent || !baseId || !timeline || (sent && sent.from === landedParent)) return;
    const controller = new AbortController();
    loadTimeline(userId, landedParent, controller.signal).then(({ timeline: before }) => {
      if (controller.signal.aborted) return;
      const back = before ? loadSent(landedParent, before, storage()) : null;
      if (before && back && (back.notes.length > 0 || back.ask)) {
        setSent(sentOf(landedParent, back.notes, back.ask, before));
        clearSent(landedParent, storage());
        setSentTick((value) => value + 1);
      } else if (landedReport) setSent(sentFromReport(landedParent, landedReport));
    }, () => {
      if (!controller.signal.aborted && landedReport) setSent(sentFromReport(landedParent, landedReport));
    });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `sent` is read only to see whether the card is already there
  }, [userId, landedParent, baseId, timeline, landedReport, sent === null]);
  const startAt = fresh && (src || liveMode === "ready") && startedFor !== baseId ? playFrom(fresh.whole ? "whole" : fresh.ranges) : null;
  const consumeStart = useCallback(() => setStartedFor(baseId), [baseId]);
  const fallBackToFull = useCallback(() => setFullFor(baseId), [baseId]);

  // The version shown early cannot be played (no live player, or it failed) and has no file yet, or it failed: back to the version it was made from.
  const lost = early !== null && baseId === early.id && finalPending && liveMode === "off";
  const gone = early !== null && (() => { const made = videos.find((video) => video.id === early.id); return !made || made.status === "failed" || made.status === "queued"; })();
  useEffect(() => {
    if (!early || (!lost && !gone)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the version being made failed or cannot be shown: the editor goes back to its parent
    setSkipEarly(early.id);
    setEarly(null);
    setOpenId((previous) => (previous === early.id ? early.parent : previous));
    setLandedId(null);
    setWhere({ id: early.parent, path: "making" });
    router.replace(`/?edit=${encodeURIComponent(early.parent)}`, { scroll: false });
  }, [early, lost, gone, router]);
  const applied: Applied | null = sent ? { ops: sent.ops, ask: sent.ask, ranges: sent.ranges, from: sent.from, lines: sent.lines, notes: sent.notes } : null;

  return {
    src, light, frames, linkFailed: Boolean(mine?.failed), fallBackToFull, playRange, guide: path, go, back, glow, setGlow, addAll, markApplied, restoreApplied, sentBack, applied, fresh, landed, startAt, consumeStart,
    base, label: base ? label(base) : "", status, readOnlyReason: shownReason, readOnly, busy: busyElse, finalPending, final: finalPending ? "making" : early && early.id === baseId && baseDone ? "ready" : null, earlyId: early?.id ?? null, progress, error: current?.failed ?? "",
    timeline, strip, watch, selection, target, selectedScene, notes, tray, add, undo, clear,
    tool, setTool: writeTool, canNote, draft, pinVideo, startDraft, cancelDraft, saveDraft, editNote, removeNote, selectedNote, jumpNote, clearNote: () => selectNote(null), retryNote,
    tab, setTab, sfxPanel, openSfx, closeSfx,
    playing, clock, seek, toggle, pause, selectWords, selectScene, clearSelection,
    open, close, openId, syncId, videoRef: ref, bindDriver, player, live,
    retry: () => setRound((value) => value + 1),
  };
}
