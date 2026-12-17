import { FileVideo } from "lucide-react";
import { styles } from "../_lib/editor-data";
import { chatIdOf, chatsOf, versionNumber } from "../_lib/video-chats";
import { firstQuestions, type AnswerStore, type QuestionKey } from "../_lib/video-questions";
import type { Video } from "../_lib/videos";
import { VideoProgress } from "./video-progress";
import { VideoQuestions } from "./video-questions";
import { VideoView } from "./video-view";

// The id of a video whose upload has not been given one yet.
export const PENDING_ID = "pending";

// A turn keeps its key from the first moment, so it does not remount when its video gets an id.
export type Turn = Video & { key: string; seconds?: number; previewFile?: File };

function SentMessage({ message }: { message: Pick<Video, "prompt" | "style" | "files"> }) {
    const style = styles.find((item) => item.id === message.style)?.label;
    return (
        <div className="flex max-w-[90%] flex-col items-end gap-2 self-end md:max-w-[75%]">
            <p className="sr-only">You</p>
            {message.files.length > 0 && (
                <ul aria-label="Sent attachments" className="flex max-w-full flex-wrap justify-end gap-1.5">
                    {message.files.map((file, index) => (
                        <li key={index} className="flex min-w-0 max-w-full items-center gap-1.5 rounded-xl border border-line bg-white px-2.5 py-1.5 text-[13px]" title={file.name}>
                            <FileVideo aria-hidden="true" size={14} className="shrink-0" /><span className="truncate">{file.name}</span>
                        </li>
                    ))}
                </ul>
            )}
            {message.prompt && <p className="max-w-full rounded-3xl bg-surface px-5 py-2.5 text-[15px] leading-6 break-words whitespace-pre-wrap">{message.prompt}</p>}
            {style && <p className="text-xs text-muted">Style: {style}</p>}
        </div>
    );
}

type VideoConversationProps = {
    turns: Turn[];
    userId: string;
    // The turn whose file is being sent now, and how far that is.
    uploadKey: string | undefined;
    uploadProgress: number | null;
    questions: boolean;
    answers: AnswerStore;
    onAnswer: (turn: Turn, key: QuestionKey, value: string) => void;
    onDelete: (id: string) => void;
};

export function VideoConversation({ turns, userId, uploadKey, uploadProgress, questions, answers, onAnswer, onDelete }: VideoConversationProps) {
    const chats = chatsOf(turns);
    return (
        <section id="video-conversation" aria-labelledby="chat-heading" className="motion-safe:animate-[chat-enter_260ms_ease-out_both]">
            <h1 id="chat-heading" className="sr-only">Video conversation</h1>
            <ol aria-label="Messages" className="flex flex-col gap-10">
                {turns.map((turn) => {
                    const uploadingNow = turn.key === uploadKey;
                    const showProgress = uploadingNow || turn.status === "queued" || turn.status === "processing";
                    // A stale upload from an earlier visit has no progress here; its own message says what to do. A change asks no questions.
                    const showQuestions = questions && turn.parent === null && (uploadingNow || turn.status !== "uploading");
                    const chat = chats.find((item) => item.id === chatIdOf(turn));
                    const version = chat && chat.videos.filter((item) => item.status === "done").length > 1 ? versionNumber(turn, chat) : undefined;
                    return (
                        <li id={`chat-turn-${turn.id}`} key={turn.key} className="flex min-w-0 flex-col gap-4">
                            <SentMessage message={turn} />
                            {showProgress && <VideoProgress video={turn} userId={userId} file={turn.previewFile} uploadProgress={uploadingNow ? uploadProgress : null} />}
                            {showQuestions && (
                                <VideoQuestions
                                    video={turn}
                                    firstKeys={firstQuestions({ prompt: turn.prompt, style: turn.style, seconds: turn.seconds })}
                                    local={answers[turn.key] ?? {}}
                                    onAnswer={(key, value) => onAnswer(turn, key, value)}
                                />
                            )}
                            {!uploadingNow && <VideoView video={turn} userId={userId} onDelete={onDelete} version={version} />}
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}
