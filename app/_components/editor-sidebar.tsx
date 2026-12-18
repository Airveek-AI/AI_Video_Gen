import { Compass, Ellipsis, Globe, LayoutTemplate, PanelLeft, Search, SquarePen, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { EXPLORE_PATH } from "../_lib/explore";
import { TEAM_TEMPLATES_PATH } from "../_lib/team-templates";
import { groupVideos } from "../_lib/video-groups";
import { isActive, statusText, type VideoStatus } from "../_lib/video-rules";
import { type Chat } from "../_lib/video-chats";
import { AccountMenu, type AccountMenuAction } from "./account-menu";
import { Menu } from "./menu";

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
  chats: Chat[];
  videosStatus: "loading" | "ready" | "error";
  selectedVideoId?: string;
  onSelectVideo: (id: string) => void;
  onDeleteVideo: (id: string) => void;
  onRetryVideos: () => void;
  // Explore is open; chats that have a version on Explore; share or remove a chat's newest finished version.
  exploreActive: boolean;
  // The Templates link is for the Airveek team only (their role is not null).
  teamLink: boolean;
  teamActive: boolean;
  onExploreOpen?: () => void;
  sharedChats: ReadonlySet<string>;
  onShareVideo: (chatId: string) => void;
  onUnshareVideo: (chatId: string) => void;
};

const row = "flex min-w-0 items-center gap-2 rounded-lg text-left text-sm font-normal transition-colors";

function VideoStatusMark({ status }: { status: VideoStatus }) {
  const hide = "group-hover/video:hidden group-focus-within/video:hidden group-has-[[aria-expanded=true]]/video:hidden pointer-coarse:hidden";
  return <>
    <span className="sr-only">{statusText(status)}</span>
    {status === "failed" && <span aria-hidden="true" className={`size-2 shrink-0 rounded-full bg-red-600 ${hide}`} />}
    {isActive(status) && <span aria-hidden="true" className={`size-2 shrink-0 rounded-full bg-brand-ink motion-safe:animate-pulse ${hide}`} />}
  </>;
}

export function EditorSidebar({ scope, brand, email, name, avatar, collapsed = false, drawer = false, onToggle, onNewVideo, onProfileOpen, loggingOut, onAccountAction, newVideoDisabled, chats, videosStatus, selectedVideoId, onSelectVideo, onDeleteVideo, onRetryVideos, exploreActive, teamLink, teamActive, onExploreOpen, sharedChats, onShareVideo, onUnshareVideo }: EditorSidebarProps) {
  const toggleLabel = collapsed ? "Show sidebar" : drawer ? "Close sidebar" : "Hide sidebar";
  const labelTransition = "min-w-0 overflow-hidden whitespace-nowrap motion-safe:transition-[max-width,opacity,margin] motion-safe:duration-300";
  const [query, setQuery] = useState("");
  const needle = chats.length > 5 ? query.trim().toLocaleLowerCase() : "";
  const shown = needle
    ? chats.filter((chat) => chat.title.toLocaleLowerCase().includes(needle) || chat.videos.some((video) => video.prompt.toLocaleLowerCase().includes(needle)))
    : chats;
  // A chat is placed by its newest version.
  const groups = groupVideos(shown.map((chat) => ({ ...chat, createdAt: chat.newest.createdAt })), new Date());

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
        <button id={`${scope}-new-video`} type="button" aria-current={selectedVideoId || exploreActive || teamActive ? undefined : "page"} aria-label="New Video" title={collapsed ? "New Video" : undefined} onClick={onNewVideo} disabled={newVideoDisabled}
          className={`${row} h-9 w-full ${selectedVideoId || exploreActive || teamActive ? "hover:bg-stone-200" : "bg-stone-200 hover:bg-stone-300"} disabled:cursor-not-allowed disabled:opacity-60 ${collapsed ? "gap-0 px-2.5" : "px-3"}`}>
          <SquarePen aria-hidden="true" size={16} className="shrink-0" />
          <span aria-hidden="true" className={`${labelTransition} ${collapsed ? "max-w-0 opacity-0" : "max-w-40 opacity-100"}`}>New Video</span>
        </button>
        <Link id={`${scope}-explore`} href={EXPLORE_PATH} aria-current={exploreActive ? "page" : undefined} aria-label="Explore" title={collapsed ? "Explore" : undefined} onClick={onExploreOpen}
          className={`${row} mt-0.5 h-9 w-full ${exploreActive ? "bg-stone-200 hover:bg-stone-300" : "hover:bg-stone-200"} ${collapsed ? "gap-0 px-2.5" : "px-3"}`}>
          <Compass aria-hidden="true" size={16} className="shrink-0" />
          <span aria-hidden="true" className={`${labelTransition} ${collapsed ? "max-w-0 opacity-0" : "max-w-40 opacity-100"}`}>Explore</span>
        </Link>
        {teamLink && (
          <Link id={`${scope}-templates`} href={TEAM_TEMPLATES_PATH} aria-current={teamActive ? "page" : undefined} aria-label="Templates" title={collapsed ? "Templates" : undefined} onClick={onExploreOpen}
            className={`${row} mt-0.5 h-9 w-full ${teamActive ? "bg-stone-200 hover:bg-stone-300" : "hover:bg-stone-200"} ${collapsed ? "gap-0 px-2.5" : "px-3"}`}>
            <LayoutTemplate aria-hidden="true" size={16} className="shrink-0" />
            <span aria-hidden="true" className={`${labelTransition} ${collapsed ? "max-w-0 opacity-0" : "max-w-40 opacity-100"}`}>Templates</span>
          </Link>
        )}
        {!collapsed && videosStatus === "error" && (
          <p className="px-3 pt-4 text-[13px] text-muted">
            Couldn’t load your videos. <button id={`${scope}-videos-retry`} type="button" onClick={onRetryVideos} className="underline hover:text-ink">Retry</button>
          </p>
        )}
        {!collapsed && videosStatus === "ready" && chats.length > 5 && (
          <div className="relative pt-2">
            <Search aria-hidden="true" size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
            <input id={`${scope}-video-search`} type="search" aria-label="Search videos" placeholder="Search videos" value={query} onChange={(event) => setQuery(event.target.value)}
              className="h-9 w-full rounded-lg bg-transparent py-0 pr-3 pl-9 text-sm outline-none hover:bg-stone-200/60 focus:bg-stone-200/60" />
          </div>
        )}
        {!collapsed && videosStatus === "ready" && needle && groups.length === 0 && (
          <p className="px-3 pt-4 text-[13px] text-muted">No videos found.</p>
        )}
        {!collapsed && videosStatus === "ready" && groups.map((group) => (
          <section key={group.key} aria-labelledby={`${scope}-videos-${group.key}`} className="pt-4">
            <h2 id={`${scope}-videos-${group.key}`} className="px-3 pb-1 text-xs font-medium text-muted">{group.label}</h2>
            <ul className="flex flex-col gap-0.5">
              {group.videos.map((chat) => (
                <li key={chat.id} className={`group/video flex min-w-0 items-center rounded-lg hover:bg-stone-200 ${chat.id === selectedVideoId ? "bg-stone-200" : ""}`}>
                  <button id={`${scope}-video-${chat.id}`} type="button" aria-current={chat.id === selectedVideoId ? "page" : undefined} onClick={() => onSelectVideo(chat.id)}
                    className={`${row} h-9 min-w-0 flex-1 pl-3`}>
                    <span className="min-w-0 flex-1 truncate">{chat.title}</span>
                    <VideoStatusMark status={chat.newest.status} />
                  </button>
                  <Menu id={`${scope}-video-menu-${chat.id}`} label="Video options"
                    triggerClass="mr-1 grid size-7 shrink-0 place-items-center rounded-full text-muted opacity-0 transition-opacity hover:bg-stone-300 hover:text-ink focus-visible:opacity-100 group-hover/video:opacity-100 group-focus-within/video:opacity-100 aria-expanded:bg-stone-300 aria-expanded:text-ink aria-expanded:opacity-100 pointer-coarse:opacity-100"
                    trigger={<Ellipsis aria-hidden="true" size={16} />}
                    items={[
                      sharedChats.has(chat.id)
                        ? { id: `${scope}-video-unshare-${chat.id}`, label: "Remove from Explore", icon: Globe, onSelect: () => onUnshareVideo(chat.id) }
                        : { id: `${scope}-video-share-${chat.id}`, label: "Share to Explore", icon: Globe, disabled: !chat.videos.some((video) => video.status === "done"), onSelect: () => onShareVideo(chat.id) },
                      { id: `${scope}-video-delete-${chat.id}`, label: "Delete", icon: Trash2, danger: true, disabled: chat.videos.some((video) => video.status === "processing"), onSelect: () => onDeleteVideo(chat.id) },
                    ]}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
      <footer id={`${scope}-footer`} aria-label="Account" className={`-mx-2 shrink-0 border-t px-2 pt-2 ${collapsed ? "border-transparent" : "border-stone-200"}`}>
        <AccountMenu id={`${scope}-account-menu`} email={email} name={name} avatar={avatar} collapsed={collapsed} drawer={drawer}
          loggingOut={loggingOut} onProfileOpen={onProfileOpen} onAction={onAccountAction} />
      </footer>
    </div>
  );
}
