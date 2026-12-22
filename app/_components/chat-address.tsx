"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useLayoutEffect, useRef } from "react";
import { decideAddress, hrefOf, knownOf, parseAddress, sameAddress, type Address, type Screen } from "../_lib/chat-address";
import { PROFILE_PATH } from "../_lib/profile";
import { chatIdOf } from "../_lib/video-chats";
import { isActive } from "../_lib/video-rules";
import type { Video } from "../_lib/videos";

type Props = {
  accountId: string | undefined;
  // The whole list, also the video being uploaded.
  videos: readonly Video[];
  listReady: boolean;
  screen: Screen;
  // True while the open chat has turns of its own on screen (the list may not have them yet).
  hasTurns: boolean;
  earlyId: string | null;
  uploading: boolean;
  // Chats made on this page. The list may be behind on them.
  made: ReadonlySet<string>;
  // Counts what the creator opened: a chat, the editor, New Video.
  steps: number;
  // The creator has not done anything yet, so a video being made may open by itself.
  untouched: boolean;
  onShow: (screen: Screen, keepDraft: boolean) => void;
  onStyle: (source: string, styleId: string | null) => void;
  onStale: () => void;
};

// Keeps the address and the screen in step (see decideAddress). It draws nothing. The address is read from the window, not from the
// hooks: the hooks only say that it changed, a moment later. History is written directly, so no page is fetched for a new query.
export function ChatAddress({ accountId, videos, listReady, screen, hasTurns, earlyId, uploading, made, steps, untouched, onShow, onStyle, onStale }: Props) {
  const router = useRouter();
  usePathname();
  useSearchParams();
  const seen = useRef<Address | null>(null);
  const account = useRef<string | undefined>(undefined);
  const stepsSeen = useRef(steps);
  const openedFor = useRef<string | undefined>(undefined);
  const listed = useRef(new Set<string>());
  // The address a step back was asked from: nothing is decided until the browser has made it.
  const leaving = useRef<string | null>(null);

  // After every render: each of these values can change what the address should be, and most of the time nothing is left to do.
  useLayoutEffect(() => {
    const search = window.location.pathname + window.location.search;
    if (leaving.current === search) return;
    leaving.current = null;

    const here = parseAddress(window.location.pathname, window.location.search, PROFILE_PATH);
    const ready = accountId !== undefined && listReady;
    const switched = account.current !== undefined && account.current !== accountId;
    account.current = accountId;
    const acted = steps !== stepsSeen.current;
    stepsSeen.current = steps;
    // On a fresh visit, the newest video that is still in line or being edited opens once, unless the creator has done something.
    let active: string | null = null;
    if (ready && openedFor.current !== accountId) {
      openedFor.current = accountId;
      const video = untouched ? videos.find((item) => isActive(item.status)) : undefined;
      active = video ? chatIdOf(video) : null;
    }
    // Once the list has had a new chat, the list is right about it from then on (it may be deleted on another device).
    for (const video of videos) if (made.has(video.id)) listed.current.add(video.id);
    const kept = new Set([...made].filter((id) => !listed.current.has(id)));
    if (hasTurns && screen.at !== "start") kept.add(screen.at === "chat" ? screen.id : screen.chat);

    // Back and Forward start the message afresh, as a pick in the sidebar does. Words typed while the page loads stay.
    const keepDraft = seen.current === null || here.at === "style" || sameAddress(here, seen.current);
    const decision = decideAddress({
      here, seen: seen.current, screen, acted, switched, ready, uploading, active,
      from: (window.history.state as { airveekFrom?: string } | null)?.airveekFrom ?? null,
      ...knownOf(videos, kept, earlyId),
    });
    if (decision.hold) return;
    seen.current = here;
    const { write } = decision;
    if (write) {
      const href = hrefOf(write.to);
      if (here.at === "away") router.push(href);
      else if (write.how === "back") {
        leaving.current = search;
        window.history.back();
      } else {
        const state = window.history.state as { airveekFrom?: string } | null;
        if (write.how === "push") window.history.pushState({ airveekFrom: search }, "", href);
        else window.history.replaceState({ airveekFrom: state?.airveekFrom }, "", href);
        seen.current = write.to;
      }
    }
    if (decision.show) {
      onShow(decision.show, keepDraft);
      if (decision.show.at === "chat" && kept.has(decision.show.id)) onStale();
    }
    if (decision.style) onStyle(decision.style.source, decision.style.style);
  });
  return null;
}
