"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { addOp, clearTray, loadTray, saveTray, targetLabel, type Ask, type DirectOp, type Target, type TrayItem } from "../_lib/edit-tray";
import { changedRanges, editTime, parentOf, pathOfOp, playFrom, trayLine, type Applied, type GuidePath, type Lane, type Range } from "../_lib/edit-guide";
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

export type ChatEditor = {
  /** The version being edited, or null while the editor is closed. Every other field refers to this version. */
  base: Video | null;
  /** "v3": the number shown to the creator for `base`. */
  label: string;
  /** Where the editor is: see EditorStatus. Panels show their own empty or error state from this. */
  status: EditorStatus;
  /** Set when `status` is "readonly" or "empty"; null otherwise. */
  readOnlyReason: ReadOnlyReason | null;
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
  /** The quick edits waiting to be applied. At most 20. Kept in localStorage per version. */
  tray: TrayItem[];
  /** Adds an edit to the tray, merging by the plan's rules. Returns an error text, or null when it was added. */
  add: (op: DirectOp) => string | null;
  /** Removes tray item `index` (0-based). */
  remove: (index: number) => void;
  /** Removes the newest tray item. */
  undo: () => void;
  /** Empties the tray, in memory and in storage. Call it when the base moves on or after Apply. */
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
  /** Opens tray item `index`: the step that holds it, pre-filled, with the playhead on it. */
  jump: (index: number) => void;
  /** At Apply: remembers what was sent and where it sat, and shows the making step. Call it before the tray is cleared. */
  markApplied: (ask: Ask | null) => void;
  /** After a failed change: puts the sent edits back into the tray. */
  restoreApplied: () => void;
  /** What was last sent from this chat editor, or null. */
  applied: Applied | null;
  /** The new version landed: its changed parts (null until its timeline is here, or when this is not a version just made).
   *  `rows[i]` is where the i-th sent change sits in the new version (null: the whole film or not found). */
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

type Loaded = { id: string; round: number; timeline: Timeline | null; strip: string | null; tray: TrayItem[]; failed: string | null };
type Links = { id: string; round: number; watch: string | null; proxy: string | null; frames: string | null; failed: boolean };
type Where = { id: string | null; path: GuidePath };
type Sent = Applied & { before: Timeline };
type Pick_ = { id: string; sel: Selection | null };

const LINK_LIFETIME_MS = 50 * 60 * 1000;
const noTray: TrayItem[] = [];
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
  const [where, setWhere] = useState<Where>({ id: null, path: "home" });
  const [glow, setGlow] = useState<Lane[]>(noLanes);
  const [sent, setSent] = useState<Sent | null>(null);
  const [landedId, setLandedId] = useState<string | null>(null);
  const [startedFor, setStartedFor] = useState<string | null>(null);
  const [fullFor, setFullFor] = useState<string | null>(null);
  const stopAt = useRef<number | null>(null);
  const ref = useRef<HTMLVideoElement | null>(null);
  const [clock] = useState(() => createTimeStore());

  // The timeline, its strip picture and the saved tray of this version.
  useEffect(() => {
    if (!userId || !baseId) return;
    const controller = new AbortController();
    loadTimeline(userId, baseId, controller.signal).then(({ timeline, strip }) => {
      const tray = timeline ? loadTray(baseId, timeline) : noTray;
      setLoaded({ id: baseId, round, timeline, strip, tray, failed: null });
    }, (failure: unknown) => {
      if (controller.signal.aborted) return;
      setLoaded({ id: baseId, round, timeline: null, strip: null, tray: noTray, failed: failure instanceof Error ? failure.message : TIMELINE_LOAD_TEXT });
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
  const tray = current?.tray ?? noTray;
  const strip = current?.strip ?? null;
  const mine = links && links.id === baseId ? links : null;
  const watch = mine?.watch ?? null;
  const light = Boolean(mine?.proxy) && fullFor !== baseId;
  const src = mine ? (light ? mine.proxy : mine.watch) : null;
  const frames = mine?.frames ?? null;
  const path: GuidePath = where.id === baseId ? where.path : "home";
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

  const setTray = useCallback((next: TrayItem[]) => {
    if (!baseId || !timeline) return;
    setLoaded((previous) => (previous && previous.id === baseId ? { ...previous, tray: next } : previous));
    if (next.length === 0) clearTray(baseId);
    else saveTray(baseId, timeline.plan, next);
  }, [baseId, timeline]);

  const addAll = useCallback((ops: DirectOp[]): string | null => {
    if (!timeline || readOnly) return "This version can’t be edited right now.";
    let items = tray;
    for (const op of ops) {
      const result = addOp(items, op, timeline);
      if (result.error !== null) return result.error;
      items = result.items;
    }
    setTray(items);
    return null;
  }, [timeline, readOnly, tray, setTray]);
  const add = useCallback((op: DirectOp): string | null => addAll([op]), [addAll]);
  const remove = useCallback((index: number) => setTray(tray.filter((_, at) => at !== index)), [tray, setTray]);
  const undo = useCallback(() => setTray(tray.slice(0, -1)), [tray, setTray]);
  const clear = useCallback(() => setTray([]), [setTray]);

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
    setWhere({ id: null, path: "home" });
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

  const jump = useCallback((index: number) => {
    const item = tray[index];
    if (!item || !timeline) return;
    const time = editTime(item.op, timeline);
    if (readOnly) {
      if (time) seek(time.t0);
      return;
    }
    const op = item.op;
    setWhere({ id: baseId, path: pathOfOp(op, timeline) });
    if (op.op === "text" || op.op === "layout" || op.op === "remove_scene") {
      const scene = timeline.scenes.find((one) => one.words === op.at);
      if (scene) pickScene(scene.id);
      else setPick(null);
    } else if (op.op === "fix" || op.op === "highlight" || op.op === "cut") {
      const range = parseRange(op.words);
      if (!range || !pickWords(range.a, range.b)) setPick(null);
    } else if (op.op === "zoom") {
      if (!pickWords(op.word, op.word)) setPick(null);
    } else {
      setPick(null);
    }
    if (time) seek(time.t0);
  }, [tray, timeline, readOnly, baseId, seek, pickScene, pickWords]);

  const markApplied = useCallback((ask: Ask | null) => {
    if (!baseId || !timeline) return;
    const lines = tray.map((item, index) => trayLine(item, timeline, index + 1));
    if (ask && ask.text.trim()) lines.push({ n: lines.length + 1, at: ask.target ? clockText(ask.target.t0) : "All", text: `Ask AI · ${ask.target ? `${targetLabel(ask.target, timeline)}: ` : ""}“${Array.from(ask.text.trim()).slice(0, 60).join("")}”` });
    setSent({ ops: tray.map((item) => item.op), ask, ranges: tray.map((item) => editTime(item.op, timeline)), from: baseId, lines, before: timeline });
    setLandedId(null);
    setWhere({ id: baseId, path: "making" });
  }, [baseId, timeline, tray]);
  const restoreApplied = useCallback(() => {
    if (!sent || sent.from !== baseId) return;
    addAll(sent.ops);
    go("changes");
  }, [sent, baseId, addAll, go]);
  const landed = useCallback((id: string) => {
    setLandedId(id);
    setWhere({ id, path: "ready" });
    setStartedFor(null);
  }, []);

  const fresh = useMemo(() => {
    if (!sent || !timeline || !landedId || landedId !== baseId || sent.from === baseId) return null;
    const found = changedRanges(sent.before, timeline, sent);
    const rows = sent.ops.map((op) => {
      const one = changedRanges(sent.before, timeline, { ops: [op], ask: null });
      return one === "whole" ? null : one[0] ?? null;
    });
    return found === "whole" ? { ranges: [], whole: true, rows } : { ranges: found, whole: false, rows };
  }, [sent, timeline, landedId, baseId]);
  const startAt = fresh && src && startedFor !== baseId ? playFrom(fresh.whole ? "whole" : fresh.ranges) : null;
  const consumeStart = useCallback(() => setStartedFor(baseId), [baseId]);
  const fallBackToFull = useCallback(() => setFullFor(baseId), [baseId]);
  const applied: Applied | null = sent ? { ops: sent.ops, ask: sent.ask, ranges: sent.ranges, from: sent.from, lines: sent.lines } : null;

  return {
    src, light, frames, linkFailed: Boolean(mine?.failed), fallBackToFull, playRange, guide: path, go, back, glow, setGlow, addAll, jump, markApplied, restoreApplied, applied, fresh, landed, startAt, consumeStart,
    base, label: base ? label(base) : "", status, readOnlyReason: shownReason, readOnly, busy, error: current?.failed ?? "",
    timeline, strip, watch, selection, target, selectedScene, tray, add, remove, undo, clear,
    playing, clock, seek, toggle, pause, selectWords, selectScene, clearSelection,
    open, close, openId, syncId, videoRef: ref, player,
    retry: () => setRound((value) => value + 1),
  };
}
