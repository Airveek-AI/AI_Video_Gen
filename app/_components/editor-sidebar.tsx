import { PanelLeft, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { isActive, statusText, type VideoStatus } from "../_lib/video-rules";
import { type Video } from "../_lib/videos";
import { AccountMenu, type AccountMenuAction } from "./account-menu";

type EditorSidebarProps = {
  scope: string;
  brand: ReactNode;
  email: string;
  name: string;
  avatar: string | null;
  collapsed?: boolean;
  drawer?: boolean;
  onToggle: () => void;
  onNewVideo: () => void;
  onProfileOpen?: () => void;
  loggingOut: boolean;
  onAccountAction: (action: AccountMenuAction) => void;
  newVideoDisabled: boolean;
  videos: Video[];
  videosStatus: "loading" | "ready" | "error";
  selectedVideoId?: string;
  onSelectVideo: (id: string) => void;
  onRetryVideos: () => void;
};

const pill = "flex min-w-0 items-center gap-2 rounded-full text-left text-[13px]/4 font-medium transition-colors";

function VideoStatusMark({ status }: { status: VideoStatus }) {
  return <>
    <span className="sr-only">{statusText(status)}</span>
    {status === "failed" && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-red-600" />}
    {isActive(status) && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-brand-ink motion-safe:animate-pulse" />}
  </>;
}

export function EditorSidebar({ scope, brand, email, name, avatar, collapsed = false, drawer = false, onToggle, onNewVideo, onProfileOpen, loggingOut, onAccountAction, newVideoDisabled, videos, videosStatus, selectedVideoId, onSelectVideo, onRetryVideos }: EditorSidebarProps) {
  const toggleLabel = collapsed ? "Show sidebar" : drawer ? "Close sidebar" : "Hide sidebar";
  const labelTransition = "min-w-0 overflow-hidden whitespace-nowrap motion-safe:transition-[max-width,opacity,margin] motion-safe:duration-300";

  return (
    <div className={`flex h-full min-h-0 flex-col gap-2 overflow-hidden px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] md:py-2 ${drawer ? "bg-canvas" : "bg-surface"}`}>
      <div className="relative flex h-9 shrink-0 items-center justify-end">
        <div className={`pointer-events-none absolute left-2 flex items-center overflow-hidden motion-safe:transition-opacity motion-safe:duration-200 md:left-[18px] [&_svg]:h-[17px] [&_svg]:w-[104px] ${collapsed ? "opacity-0" : "opacity-100"}`}>{brand}</div>
        <button id={`${scope}-toggle`} type="button" aria-label={toggleLabel} aria-expanded={!collapsed} title={toggleLabel} autoFocus={drawer} onClick={onToggle} className="group relative grid size-9 shrink-0 place-items-center rounded-full text-stone-500 transition-colors hover:bg-stone-200">
          <span aria-hidden="true" className={`absolute text-xl leading-none font-black text-ink transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0 ${collapsed ? "opacity-100" : "opacity-0"}`}>A</span>
          <PanelLeft aria-hidden="true" size={16} className={`transition-opacity ${collapsed ? "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" : "opacity-100"}`} />
        </button>
      </div>
      <nav id={`${scope}-nav`} aria-label="Video navigation" className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <button id={`${scope}-new-video`} type="button" aria-current={selectedVideoId ? undefined : "page"} aria-label="New Video" title={collapsed ? "New Video" : undefined} onClick={onNewVideo} disabled={newVideoDisabled}
          className={`${pill} h-10 w-full ${selectedVideoId ? "hover:bg-stone-200" : "bg-stone-200 hover:bg-stone-300"} disabled:cursor-not-allowed disabled:opacity-60 md:h-9 ${collapsed ? "gap-0 px-2.5" : "px-3"}`}>
          <Plus aria-hidden="true" size={16} className="shrink-0" />
          <span aria-hidden="true" className={`${labelTransition} ${collapsed ? "max-w-0 opacity-0" : "max-w-40 opacity-100"}`}>New Video</span>
        </button>
        {!collapsed && videosStatus === "error" && (
          <p className="px-3 pt-4 text-[13px] text-muted">
            Couldn’t load your videos. <button id={`${scope}-videos-retry`} type="button" onClick={onRetryVideos} className="underline hover:text-ink">Retry</button>
          </p>
        )}
        {!collapsed && videosStatus === "ready" && videos.length > 0 && (
          <section aria-labelledby={`${scope}-videos-heading`} className="pt-4">
            <h2 id={`${scope}-videos-heading`} className="px-3 pb-1 text-xs font-medium text-muted">Your videos</h2>
            <ul className="flex flex-col gap-0.5">
              {videos.map((video) => (
                <li key={video.id}>
                  <button id={`${scope}-video-${video.id}`} type="button" aria-current={video.id === selectedVideoId ? "page" : undefined} onClick={() => onSelectVideo(video.id)}
                    className={`${pill} h-9 w-full px-3 hover:bg-stone-200 ${video.id === selectedVideoId ? "bg-stone-200" : ""}`}>
                    <span className="min-w-0 flex-1 truncate">{video.title}</span>
                    <VideoStatusMark status={video.status} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </nav>
      <footer id={`${scope}-footer`} aria-label="Account" className={`-mx-2 shrink-0 border-t px-2 pt-2 ${collapsed ? "border-transparent" : "border-stone-200"}`}>
        <AccountMenu id={`${scope}-account-menu`} email={email} name={name} avatar={avatar} collapsed={collapsed} drawer={drawer}
          loggingOut={loggingOut} onProfileOpen={onProfileOpen} onAction={onAccountAction} />
      </footer>
    </div>
  );
}
