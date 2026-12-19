"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { targetLabel, type Ask, type DirectOp, type NoteKind, type Target, type TrayItem } from "../_lib/edit-tray";
import { changedRanges, mergeRanges, parentOf, playFrom, type Applied, type GuidePath, type Lane, type Range } from "../_lib/edit-guide";
import {
  addNote, isPin, loadNotes, noteFromOp, pinAt, rangeOfNote, retargetNote, saveNotes, targetOf, trayOf,
  type Hit, type Note, type NoteAt, type NoteProgress,
} from "../_lib/notes";
import { clock as clockText, parseRange, sceneAt, wordsIn, type Scene, type Timeline } from "../_lib/timeline";
import { TIMELINE_LOAD_TEXT } from "../_lib/video-rules";
import { getResult, loadTimeline, type Video } from "../_lib/videos";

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
export type Draft = { at: NoteAt; hit: Hit | null; preset: NoteKind | null; editing: string | null };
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
  /** A version in this chat is queued or processing. The bar shows the worker's step while this is true. */
  busy: boolean;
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
  /** After a failed change: puts the sent notes back. */
  restoreApplied: () => void;
  /** What was last sent from this chat editor, or null. */
  applied: Applied | null;
  /** The new version landed: its changed parts (null until its timeline is here, or when this is not a version just made).
   *  `rows[i]` is where the i-th sent note sits in the new version (null: the whole film or not found); the chat box's ask, if any, is last. */
  fresh: { ranges: Range[]; whole: boolean; rows: (Range | null)[] } | null;
  /** The new version is now the one being edited. Call it just before the editor moves to it. */
  landed: (id: string) => void;
  /** Where the player should start and play by itself (the first change minus 1.5 s), or null. */
  startAt: number | null;
  consumeStart: () => void;
  /** Selects the words a..b and seeks to the first one. Null clears the selection. Ignored while read-only. */
  selectWords: (a: number, b: number) => void;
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
  /** For editor-player.tsx only: the video element, and what it reports back. */
  videoRef: RefObject<HTMLVideoElement | null>;
  player: PlayerBind;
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
type Where = { id: string | null; path: GuidePath };
type Sent = Applied & { before: Timeline };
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
const noLanes: Lane[] = [];

type Input = { userId: string | undefined; videos: readonly Video[]; busy: boolean; label: (video: Video) => string };

export function useChatEditor({ userId, videos, busy, label }: Input): ChatEditor {
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(null);
  const pushed = useRef(false);
  const base = useMemo(() => (openId ? videos.find((video) => video.id === openId && video.status === "done") ?? null : null), [openId, videos]);
  const baseId = base?.id ?? null;
  const [round, setRound] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [links, setLinks] = useState<Links | null>(null);
  const [linkRound, setLinkRound] = useState(0);
  const [pick, setPick] = useState<Pick_ | null>(null);
  const [playing, setPlaying] = useState(false);
  const [where, setWhere] = useState<Where>({ id: null, path: "notes" });
  const [glow, setGlow] = useState<Lane[]>(noLanes);
  const [sent, setSent] = useState<Sent | null>(null);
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
  const [clock] = useState(() => createTimeStore());

  // The timeline, its strip picture and the saved notes of this version.
  useEffect(() => {
    if (!userId || !baseId) return;
    const controller = new AbortController();
    loadTimeline(userId, baseId, controller.signal).then(({ timeline, strip }) => {
      const notes = timeline ? loadNotes(baseId, timeline, storage()) : noNotes;
      setLoaded({ id: baseId, round, timeline, strip, notes, failed: null });
    }, (failure: unknown) => {
      if (controller.signal.aborted) return;
      setLoaded({ id: baseId, round, timeline: null, strip: null, notes: noNotes, failed: failure instanceof Error ? failure.message : TIMELINE_LOAD_TEXT });
    });
    return () => controller.abort();
  }, [userId, baseId, round]);

  // The signed play link, renewed a little before it expires.
  useEffect(() => {
    if (!userId || !baseId) return;
    let alive = true;
    getResult(userId, baseId).then((found) => {
      if (alive) setLinks({ id: baseId, round: linkRound, watch: found.watch, proxy: found.proxy, frames: found.frames, failed: false });
    }, () => {
      if (alive) setLinks((previous) => (previous && previous.id === baseId && previous.watch ? previous : { id: baseId, round: linkRound, watch: null, proxy: null, frames: null, failed: true }));
    });
    const timer = window.setTimeout(() => setLinkRound((value) => value + 1), LINK_LIFETIME_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [userId, baseId, linkRound]);

  // A new version starts at 0:00, paused.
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
    else if (!base.changeable) { status = "readonly"; readOnlyReason = "expired"; }
    else if (base.quality === "high" || timeline?.editable === false) { status = "readonly"; readOnlyReason = "high"; }
    else if (!timeline) { status = "empty"; readOnlyReason = "missing"; }
    else status = "ready";
  }
  const readOnly = status !== "ready" || busy;
  const shownReason: ReadOnlyReason | null = readOnlyReason ?? (busy && status === "ready" ? "busy" : null);

  const duration = timeline?.duration ?? 0;
  const seek = useCallback((seconds: number, fast = false) => {
    stopAt.current = null;
    const video = ref.current;
    const limit = video && Number.isFinite(video.duration) ? video.duration : duration;
    const at = Math.max(0, Math.min(Number.isFinite(seconds) ? seconds : 0, limit > 0 ? limit : seconds));
    if (video) {
      if (fast && typeof video.fastSeek === "function") video.fastSeek(at);
      else video.currentTime = at;
    }
    clock.set(at);
  }, [clock, duration]);

  const toggle = useCallback(() => {
    const video = ref.current;
    if (!video) return;
    stopAt.current = null;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  }, []);
  const pause = useCallback(() => {
    stopAt.current = null;
    ref.current?.pause();
  }, []);
  const playRange = useCallback((t0: number, t1: number) => {
    seek(t0);
    stopAt.current = t1;
    void ref.current?.play().catch(() => undefined);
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

  const pickWords = useCallback((a: number, b: number): boolean => {
    if (!baseId || !timeline) return false;
    const low = Math.min(a, b);
    const high = Math.max(a, b);
    const words = wordsIn(timeline, low, high);
    if (words.length === 0) return false;
    setPick({ id: baseId, sel: { a: low, b: high, kind: "words", scene: null } });
    seek(words[0]!.t0);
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

  const selectWords = useCallback((a: number, b: number) => {
    if (!readOnly) pickWords(a, b);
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

  const canNote = status === "ready" && !busy;
  const progress = useMemo(() => (busy ? videos.findLast((video) => video.parent !== null && video.status === "processing")?.noteProgress ?? null : null), [busy, videos]);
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
    const video = ref.current;
    video?.pause();
    const t = Math.max(0, Math.min(timeline.duration, video ? video.currentTime : clock.get()));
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
    ref.current?.pause();
    const t = note.at === null ? null : isPin(note.at) ? note.at.t : note.at.t0;
    if (t !== null) seek(t);
  }, [notes, timeline, selectNote, seek]);
  const editNote = useCallback((id: string) => {
    const note = notes.find((item) => item.id === id);
    if (!note || !timeline || readOnly) return;
    jumpNote(id);
    setDraft({ at: note.at ?? { t0: 0, t1: 0, lane: null }, hit: null, preset: note.kindBy === "user" ? note.kind : null, editing: id });
  }, [notes, timeline, readOnly, jumpNote, setDraft]);
  const removeNote = useCallback((id: string) => {
    setNotes(notes.filter((note) => note.id !== id));
    if (draft?.editing === id) setDraftState(null);
  }, [notes, setNotes, draft]);
  const retryNote = useCallback((id: string): string | null => {
    const old = sent?.notes.find((note) => note.id === id);
    if (!old || !timeline || !sent) return "That note isn’t here any more.";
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

  const open = useCallback((id: string) => {
    setOpenId(id);
    pushed.current = true;
    router.push(`/?edit=${encodeURIComponent(id)}`, { scroll: false });
  }, [router]);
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
        ref.current?.pause();
      }
    },
    onPlaying: setPlaying,
    renewLink: () => setLinkRound((value) => value + 1),
  }), [clock]);

  const markApplied = useCallback((ask: Ask | null, sentNotes?: Note[]) => {
    if (!baseId || !timeline) return;
    const list = sentNotes ?? notes;
    const lines = list.map((note, index) => ({ n: index + 1, at: note.at ? clockText(isPin(note.at) ? note.at.t : note.at.t0) : "All", text: note.text }));
    if (ask && ask.text.trim()) lines.push({ n: lines.length + 1, at: ask.target ? clockText(ask.target.t0) : "All", text: `Ask AI · ${ask.target ? `${targetLabel(ask.target, timeline)}: ` : ""}“${Array.from(ask.text.trim()).slice(0, 60).join("")}”` });
    const ranges = list.map((note) => rangeOfNote(note, timeline));
    if (ask && ask.text.trim()) ranges.push(ask.target ? { t0: ask.target.t0, t1: ask.target.t1 } : null);
    setSent({ ops: list.flatMap((note) => note.ops), ask, ranges, from: baseId, lines, notes: list, before: timeline });
    setLandedId(null);
    setWhere({ id: baseId, path: "making" });
    setTab("notes");
  }, [baseId, timeline, notes]);
  const restoreApplied = useCallback(() => {
    if (!sent || sent.from !== baseId || !baseId) return;
    setNotes(sent.notes);
    setWhere({ id: baseId, path: "notes" });
  }, [sent, baseId, setNotes]);
  const landed = useCallback((id: string) => {
    setLandedId(id);
    setWhere({ id, path: "ready" });
    setStartedFor(null);
  }, []);

  const fresh = useMemo(() => {
    if (!sent || !timeline || !landedId || landedId !== baseId || sent.from === baseId) return null;
    // One row per sent note, then the chat box's ask: where it sits in the new version.
    const rowOf = (ops: DirectOp[], ask: Ask | null): Range | null => {
      const found = changedRanges(sent.before, timeline, { ops, ask });
      return found === "whole" ? null : found[0] ?? null;
    };
    const rows = sent.notes.map((note) => (note.ops.length > 0 ? rowOf(note.ops, null) : rowOf([], { text: note.text, target: note.target })));
    if (sent.ask && sent.ask.text.trim()) rows.push(rowOf([], sent.ask));
    const found = changedRanges(sent.before, timeline, { ops: sent.ops, ask: null });
    const aiRanges = rows.filter((row): row is Range => row !== null);
    const ranges = mergeRanges([...(found === "whole" ? [] : found), ...aiRanges], 0.5);
    const whole = ranges.length === 0 && (found === "whole" || rows.some((row) => row === null));
    return { ranges, whole, rows };
  }, [sent, timeline, landedId, baseId]);
  const startAt = fresh && src && startedFor !== baseId ? playFrom(fresh.whole ? "whole" : fresh.ranges) : null;
  const consumeStart = useCallback(() => setStartedFor(baseId), [baseId]);
  const fallBackToFull = useCallback(() => setFullFor(baseId), [baseId]);
  const applied: Applied | null = sent ? { ops: sent.ops, ask: sent.ask, ranges: sent.ranges, from: sent.from, lines: sent.lines, notes: sent.notes } : null;

  return {
    src, light, frames, linkFailed: Boolean(mine?.failed), fallBackToFull, playRange, guide: path, go, back, glow, setGlow, addAll, markApplied, restoreApplied, applied, fresh, landed, startAt, consumeStart,
    base, label: base ? label(base) : "", status, readOnlyReason: shownReason, readOnly, busy, progress, error: current?.failed ?? "",
    timeline, strip, watch, selection, target, selectedScene, notes, tray, add, undo, clear,
    tool, setTool: writeTool, canNote, draft, pinVideo, startDraft, cancelDraft, saveDraft, editNote, removeNote, selectedNote, jumpNote, clearNote: () => selectNote(null), retryNote,
    tab, setTab, sfxPanel, openSfx, closeSfx,
    playing, clock, seek, toggle, pause, selectWords, selectScene, clearSelection,
    open, close, openId, syncId, videoRef: ref, player,
    retry: () => setRound((value) => value + 1),
  };
}
