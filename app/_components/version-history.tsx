import { ChevronDown, Download, History, Pencil, Play, Undo2 } from "lucide-react";
import { useState } from "react";
import { versionTitle } from "../_lib/notes";
import { canChangeFrom, versionRows } from "../_lib/video-chats";
import { getResult, type Video } from "../_lib/videos";

const action = "inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-[13px] font-medium hover:bg-surface disabled:opacity-50";
const timeFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const statusText = { uploading: "Uploading", queued: "In line", processing: "Making it", failed: "Didn’t finish", done: "" } as const;

type Props = {
  chatVideos: Video[];
  userId: string;
  uploading: boolean;
  // The version the next change starts from, when the creator picked one.
  targetId?: string;
  onContinue: (id: string) => void;
  // Opens the chat editor on this version.
  onEdit?: (id: string) => void;
};

// Every version of the open chat, newest first, in one quiet list.
export function VersionHistory({ chatVideos, userId, uploading, targetId, onContinue, onEdit }: Props) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const rows = versionRows(chatVideos);
  const count = rows.filter((row) => row.number > 0).length;
  if (rows.length < 2) return null;

  function play(id: string) {
    const turn = document.getElementById(`chat-turn-${id}`);
    turn?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    void turn?.querySelector("video")?.play().catch(() => undefined);
  }

  async function download(id: string, version: number) {
    setError("");
    try {
      const links = await getResult(userId, id, version > 0 ? version : undefined);
      const link = document.createElement("a");
      link.href = links.download;
      link.download = "";
      link.rel = "noreferrer";
      link.click();
    } catch {
      setError("Couldn’t get that download. Try again.");
    }
  }

  return (
    <div className="mb-6 flex flex-col gap-2">
      <button id="versions-button" type="button" aria-expanded={open} aria-controls="versions-list" onClick={() => setOpen((value) => !value)}
        className="inline-flex h-9 items-center gap-1.5 self-start rounded-full border border-line bg-white px-3.5 text-[13px] font-medium hover:bg-surface">
        <History aria-hidden="true" size={15} />Versions ({count})<ChevronDown aria-hidden="true" size={14} className={open ? "rotate-180" : ""} />
      </button>
      {open && (
        <ol id="versions-list" aria-label="Versions, newest first" className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-white">
          {rows.map(({ video, number, request }) => (
            <li key={video.id} className="flex flex-col gap-2 px-3.5 py-3 md:flex-row md:items-center md:gap-3">
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="flex items-baseline gap-2 text-[13px] text-muted">
                  <span className="font-medium text-ink">{number > 0 ? versionTitle(`v${number}`, video) : "New"}</span>
                  <time dateTime={video.createdAt}>{timeFormat.format(new Date(video.createdAt))}</time>
                  {video.status !== "done" && <span>{statusText[video.status]}</span>}
                </p>
                <p className="line-clamp-2 text-[15px] leading-6 break-words">{request}</p>
              </div>
              {video.status === "done" && number > 0 && (
                <div className="flex flex-wrap gap-2">
                  <button id={`version-play-${number}`} type="button" className={action} onClick={() => play(video.id)}><Play aria-hidden="true" size={13} />Play</button>
                  <button id={`version-download-${number}`} type="button" className={action} onClick={() => void download(video.id, number)}><Download aria-hidden="true" size={13} />Download</button>
                  {onEdit && video.changeable && (
                    <button id={`version-edit-${number}`} type="button" className={action} onClick={() => onEdit(video.id)}><Pencil aria-hidden="true" size={13} />Edit</button>
                  )}
                  {canChangeFrom(chatVideos, video.id, uploading) && (
                    <button id={`version-continue-${number}`} type="button" aria-pressed={targetId === video.id} className={action} onClick={() => onContinue(video.id)}>
                      <Undo2 aria-hidden="true" size={13} />Continue from this version
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </div>
  );
}
