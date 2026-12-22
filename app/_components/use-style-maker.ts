import { useEffect, useRef, useState } from "react";
import type { VideoStyle } from "../_lib/editor-data";
import {
  createOwnFromFile, createOwnFromLink, defaultOwnName, listOwnStyles, ownToVideoStyle, removeOwnStyle, siteOfLink, startedOwnStyle, type NewOwnStyle,
} from "../_lib/own-styles";
import { TemplateError } from "../_lib/team-templates";
import type { OwnStylesState } from "./use-own-styles";

export type StyleInput = { url: string; name?: string } | { file: File; name?: string };
// A link is a job only until the server has taken it. A file is one until it is uploaded; `id` is its style, once there is one.
export type StyleJob = { kind: "link"; name: string; site: string } | { kind: "upload"; name: string; id: string | null; fraction: number };
// Why no style was started. `upload`: a file is the way on.
export type StyleProblem = { text: string; upload: boolean };
export type StyleMaker = {
  job: StyleJob | null;
  problem: StyleProblem | null;
  clearProblem: () => void;
  // Starts one style; `onMade` gets it as soon as it exists. "cancelled" means it was taken away again.
  start: (input: StyleInput, onMade: (style: VideoStyle) => void) => Promise<"started" | "failed" | "cancelled">;
  cancel: () => void;
};

// Starts the creator's own styles from a link or a file. It belongs to the page, not to the picker, so closing the picker stops nothing.
export function useStyleMaker(userId: string | undefined, own: OwnStylesState): StyleMaker {
  const [job, setJob] = useState<StyleJob | null>(null);
  const [problem, setProblem] = useState<StyleProblem | null>(null);
  const controller = useRef<AbortController | null>(null);

  // A sign-out or another account must not keep uploading into the previous one.
  useEffect(() => () => controller.current?.abort(), [userId]);

  async function start(input: StyleInput, onMade: (style: VideoStyle) => void) {
    if (!userId || controller.current) return "failed" as const;
    const running = new AbortController();
    controller.current = running;
    setProblem(null);
    const isLink = "url" in input;
    const show = (name: string) => setJob(isLink ? { kind: "link", name, site: siteOfLink(input.url) } : { kind: "upload", name, id: null, fraction: 0 });
    show(input.name ?? "My style");
    const made: { style?: NewOwnStyle } = {};
    try {
      const name = input.name ?? defaultOwnName(own.fresh ? own.styles : await listOwnStyles(userId).catch(() => own.styles));
      running.signal.throwIfAborted();
      const onCreated = (style: NewOwnStyle) => {
        made.style = style;
        running.signal.throwIfAborted();
        const started = startedOwnStyle(style, name, isLink);
        if (!isLink) setJob({ kind: "upload", name, id: style.id, fraction: 0 });
        own.add(started);
        onMade(ownToVideoStyle(started));
      };
      if (isLink) onCreated(await createOwnFromLink(userId, name, input.url));
      else {
        await createOwnFromFile(userId, { name, file: input.file }, (fraction) => setJob((now) => (now?.kind === "upload" ? { ...now, fraction } : now)), running.signal, onCreated);
        if (made.style) own.add(startedOwnStyle(made.style, name, true));
      }
      return "started" as const;
    } catch (failure) {
      if (running.signal.aborted) {
        if (made.style) {
          own.forget(made.style.id);
          await removeOwnStyle(userId, made.style.id).catch(() => undefined);
        }
        return "cancelled" as const;
      }
      // A style that exists says itself what went wrong (its upload did not finish).
      if (!made.style) {
        setProblem({
          text: failure instanceof Error ? failure.message : "Something went wrong. Try again.",
          upload: isLink && failure instanceof TemplateError && failure.code === "link_not_video",
        });
      }
      return "failed" as const;
    } finally {
      controller.current = null;
      setJob(null);
      own.refresh();
    }
  }

  return { job, problem, clearProblem: () => setProblem(null), start, cancel: () => controller.current?.abort() };
}
