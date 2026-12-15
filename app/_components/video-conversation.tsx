import { FileVideo } from "lucide-react";
import { styles } from "../_lib/editor-data";
import type { Video } from "../_lib/videos";
import { VideoView } from "./video-view";

export type VideoMessage = Pick<Video, "prompt" | "style" | "files">;

function SentMessage({ message }: { message: VideoMessage }) {
    const style = styles.find((item) => item.id === message.style)?.label;
    return (
        <div className="flex max-w-[90%] flex-col gap-2 self-end rounded-3xl bg-surface px-4 py-3 text-sm">
            <p className="sr-only">You</p>
            {message.prompt && <p className="break-words whitespace-pre-wrap">{message.prompt}</p>}
            {style && <p className="text-xs text-muted">Style: {style}</p>}
            {message.files.length > 0 && (
                <ul aria-label="Sent attachments" className="flex flex-wrap gap-1.5">
                    {message.files.map((file, index) => (
                        <li key={index} className="flex min-w-0 max-w-full items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-xs" title={file.name}>
                            <FileVideo aria-hidden="true" size={14} className="shrink-0" /><span className="truncate">{file.name}</span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

type VideoConversationProps = {
    turns: Video[];
    pending?: VideoMessage;
    userId: string;
    onDeleted: (id: string) => void;
};

export function VideoConversation({ turns, pending, userId, onDeleted }: VideoConversationProps) {
    return (
        <section id="video-conversation" aria-labelledby="chat-heading" className="motion-safe:animate-[chat-enter_260ms_ease-out_both]">
            <h1 id="chat-heading" className="sr-only">Video conversation</h1>
            <ol aria-label="Messages" className="flex flex-col gap-7">
                {turns.map((turn) => (
                    <li id={`chat-turn-${turn.id}`} key={turn.id} className="flex min-w-0 flex-col gap-3">
                        <SentMessage message={turn} />
                        <VideoView video={turn} userId={userId} onDeleted={onDeleted} />
                    </li>
                ))}
                {pending && (
                    <li id="chat-pending-turn" className="flex min-w-0 flex-col gap-3">
                        <SentMessage message={pending} />
                        <p role="status" className="px-1 text-sm text-muted">Preparing your video request…</p>
                    </li>
                )}
            </ol>
        </section>
    );
}
