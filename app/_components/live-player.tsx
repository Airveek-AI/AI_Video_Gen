"use client";

import { Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { clock as clockText } from "../_lib/timeline";
import { libraryBase, libraryUrls, sandboxOrigin } from "../_lib/live-config";
import { pageOf } from "../_lib/live-pack";
import { loadMessage, parseFromSandbox, trusted, wrap, type ToSandbox } from "../_lib/live-protocol";
import { blockedSoon, type PlayerDriver } from "../_lib/player-driver";
import type { ChatEditor } from "./use-chat-editor";

// The live player is the film drawn in the browser (picture, captions, graphics and sound effects), inside a page on its own
// origin (the `sandbox/` site). This component is only the frame around it: it sends the composition and the quick edits,
// and gets the time back. It is loaded only when the editor opens on a laptop.
const START_MS = 6000;

export type LiveStatus = { ready: boolean; sounds: boolean };

type Props = { editor: ChatEditor; poster: string | null; onStatus: (status: LiveStatus) => void };

export function LivePlayer({ editor, poster, onStatus }: Props) {
  const { live, player, bindDriver, clock, startAt, consumeStart, seek } = editor;
  const frame = useRef<HTMLIFrameElement>(null);
  const origin = sandboxOrigin();
  const [ready, setReady] = useState(false);
  const [sounds, setSounds] = useState(false);
  const [blocked, setBlocked] = useState<number | null>(null);
  const time = useRef(0);
  const startedAt = useRef(0); // when the viewer last started a play
  const playing = useRef(false);
  const length = useRef<number | null>(null);
  const sent = useRef<{ state: unknown; links: unknown } | null>(null);
  const pack = live.pack;
  const links = live.links;
  const state = live.state;
  const { fail } = live;
  const code = pack?.lib.code ?? null;
  const [frameCode, setFrameCode] = useState(code);

  const post = useCallback((message: ToSandbox) => {
    const target = frame.current?.contentWindow;
    if (target && origin) target.postMessage(wrap(message), origin);
  }, [origin]);

  const sendLoad = useCallback(() => {
    const library = libraryBase();
    if (!pack || !links || !state || !library) return;
    const folders = libraryUrls(library, pack.lib);
    const message = loadMessage({ page: pageOf(pack), urls: links.urls, code: folders.code, sounds: folders.sounds, short: state.short, cues: state.cues, music: state.music, duration: pack.duration, at: clock.get(), playing: playing.current });
    if (!message) { fail(); return; }
    sent.current = { state, links };
    post(message);
  }, [pack, links, state, clock, post, fail]);

  // The page is sent once, when it says hello (the iframe's load event can fire for the blank page before it, so it is not used).
  const boot = useCallback(() => {
    if (!sent.current) sendLoad();
  }, [sendLoad]);

  // A pack made with another library folder loads the page again from scratch (a new frame says hello again).
  if (code !== frameCode && code !== null) {
    setFrameCode(code);
    setReady(false);
  }
  useEffect(() => {
    sent.current = null;
  }, [frameCode]);

  // The editor's seek, play and pause go through this.
  useEffect(() => {
    const mine: PlayerDriver = {
      play: async () => { startedAt.current = Date.now(); post({ type: "play" }); },
      pause: () => { post({ type: "pause" }); playing.current = false; player.onPlaying(false); },
      paused: () => !playing.current,
      time: () => time.current,
      seek: (seconds) => { time.current = seconds; post({ type: "seek", t: seconds }); },
      duration: () => length.current,
    };
    return bindDriver(mine);
  }, [bindDriver, post, player]);

  // What the sandbox page says.
  useEffect(() => {
    if (!origin) return;
    const onMessage = (event: MessageEvent) => {
      if (!trusted(event, origin, frame.current?.contentWindow ?? null)) return;
      const message = parseFromSandbox(event.data);
      if (!message) return;
      switch (message.type) {
        case "hello": boot(); break;
        case "ready": length.current = message.duration; setReady(true); setSounds(message.sounds); break;
        case "sounds": setSounds(true); break;
        case "time":
          time.current = message.t;
          if (playing.current !== message.playing) { playing.current = message.playing; player.onPlaying(message.playing); if (message.playing) setBlocked(null); }
          player.onTime(message.t);
          break;
        case "ended": playing.current = false; player.onPlaying(false); break;
        case "blocked":
          playing.current = false;
          player.onPlaying(false);
          // Refused right after the viewer pressed play: the preview video plays instead of asking again.
          if (blockedSoon(startedAt.current, Date.now())) { fail(); break; }
          setBlocked(clock.get());
          break;
        case "error": fail(); break;
        case "edited": break;
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [origin, boot, player, clock, fail]);

  // Quick edits: the sandbox draws the new data at once. Fresh links (the old ones last an hour) load the page again where it is.
  useEffect(() => {
    if (!ready || !sent.current || !state || !pack || !links) return;
    if (sent.current.links !== links) { sendLoad(); return; }
    if (sent.current.state !== state) {
      sent.current = { state, links };
      post({ type: "edit", short: state.short, cues: state.cues, music: state.music });
    }
  }, [ready, state, links, pack, post, sendLoad]);

  // The live player has to be ready in 6 s, or the preview video plays instead.
  useEffect(() => {
    if (ready) return;
    const timer = window.setTimeout(fail, START_MS);
    return () => window.clearTimeout(timer);
  }, [ready, fail]);

  useEffect(() => onStatus({ ready, sounds }), [ready, sounds, onStatus]);

  // Closing the editor lets go of the page and its memory.
  useEffect(() => {
    const target = frame.current;
    return () => {
      if (target?.contentWindow && origin && sent.current) target.contentWindow.postMessage(wrap({ type: "dispose" }), origin);
    };
  }, [origin]);

  // A new version that landed starts by itself, 1.5 s before its first change.
  useEffect(() => {
    if (startAt === null || !ready || !sounds) return;
    seek(startAt);
    post({ type: "play" });
    consumeStart();
  }, [startAt, ready, sounds, seek, post, consumeStart]);

  if (!origin) return null;
  return (
    <>
      {poster && !ready && <div aria-hidden="true" className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${poster})` }} />}
      <iframe
        key={frameCode ?? "none"}
        id="live-player"
        ref={frame}
        src={`${origin}/`}
        title={editor.base?.title ?? "Video"}
        sandbox="allow-scripts allow-same-origin"
        allow="autoplay"
        referrerPolicy="no-referrer"
        className={`pointer-events-none absolute inset-0 size-full border-0 bg-black ${ready ? "" : "opacity-0"}`}
      />
      {ready && !sounds && <p id="live-sounds-status" role="status" className="pointer-events-none absolute inset-x-2 bottom-2 z-10 rounded-lg bg-black/70 px-2.5 py-1.5 text-center text-[12px] leading-4 text-white">Loading sounds…</p>}
      {blocked !== null && (
        <button
          id="live-play-change"
          type="button"
          onClick={() => { seek(blocked); startedAt.current = Date.now(); post({ type: "play" }); setBlocked(null); }}
          className="absolute inset-x-3 bottom-3 z-10 inline-flex h-12 items-center justify-center gap-2 rounded-full bg-brand px-4 text-[15px] font-medium text-brand-ink shadow-md hover:bg-brand-hover"
        >
          <Play aria-hidden="true" size={18} />Play ({clockText(blocked)})
        </button>
      )}
    </>
  );
}
