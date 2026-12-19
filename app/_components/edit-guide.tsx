"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { GuideAsk } from "./guide-ask";
import { GuideCaptions } from "./guide-captions";
import { GuideChanges } from "./guide-changes";
import { GuideCut } from "./guide-cut";
import { GuideGraphics } from "./guide-graphics";
import { GuideHome } from "./guide-home";
import { GuideMaking } from "./guide-making";
import { GuideMusic } from "./guide-music";
import type { GuideTools } from "./guide-parts";
import { GuideReady } from "./guide-ready";
import { GuideZoom } from "./guide-zoom";

type Props = {
  tools: GuideTools;
  // The label of the version being made ("v2") and how far the worker is (0-100).
  next: string;
  percent: number;
  // The plain reason the last change failed, if it did.
  failure?: string;
  onOpenVersion: (id: string) => void;
  fromLabel: string;
};

// The panel beside the video. It asks one question first ("What do you want to change?"), then shows only the step for the answer.
export function EditGuide({ tools, next, percent, failure, onOpenVersion, fromLabel }: Props) {
  const { editor } = tools;
  const path = editor.guide;
  let view: ReactNode;
  let name: string;

  if (editor.busy) {
    name = "making";
    view = <GuideMaking editor={editor} next={next} percent={percent} />;
  } else if (path === "making" && failure !== undefined) {
    name = "failed";
    view = <GuideMaking editor={editor} next={next} percent={percent} failure={failure} />;
  } else if (path === "ready" && editor.fresh) {
    name = "ready";
    view = <GuideReady editor={editor} onOpenVersion={onOpenVersion} fromLabel={fromLabel} />;
  } else if (path === "changes") {
    name = "changes";
    view = <GuideChanges {...tools} />;
  } else if (path === "captions" || path.startsWith("captions.")) {
    name = path;
    view = <GuideCaptions tools={tools} path={path} />;
  } else if (path === "text" || path.startsWith("text.")) {
    name = path;
    view = <GuideGraphics tools={tools} id={path.startsWith("text.") ? path.slice(5) : null} />;
  } else if (path === "cut" || path.startsWith("cut.")) {
    name = path;
    view = <GuideCut tools={tools} path={path} />;
  } else if (path === "music") {
    name = path;
    view = <GuideMusic editor={editor} onOpenSettings={tools.onOpenSettings} />;
  } else if (path === "zoom") {
    name = path;
    view = <GuideZoom editor={editor} />;
  } else if (path === "ask") {
    name = path;
    view = <GuideAsk editor={editor} ask={tools.ask} />;
  } else {
    name = "home";
    view = <GuideHome editor={editor} />;
  }

  // A new step takes the focus (its heading), so a screen reader says where it is. Not on the first one.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    document.getElementById("guide-title")?.focus({ preventScroll: true });
  }, [name]);

  return (
    <div id="edit-guide" data-guide-scroll="" className="min-h-0 min-w-0 flex-1 scroll-pb-28 overflow-y-auto overscroll-contain pr-1">
      <p className="sr-only" aria-live="polite">{name === "home" ? "What do you want to change?" : ""}</p>
      {view}
    </div>
  );
}
