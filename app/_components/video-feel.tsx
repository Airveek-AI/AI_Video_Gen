import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { feelAnswerText, feelRow, type FeelQuestion } from "../_lib/video-feel";
import type { AnswerEntry } from "../_lib/video-questions";
import type { Video } from "../_lib/videos";

const pill = "inline-flex min-h-10 items-center rounded-full border border-line bg-white px-4 py-2 text-left text-[14px] leading-5 hover:bg-surface disabled:opacity-50";
const MAX_ANSWER = 200;

type VideoFeelProps = {
  video: Pick<Video, "id" | "status" | "step" | "answers" | "feelQuestion" | "parent">;
  local: AnswerEntry | undefined;
  onAnswer: (value: string) => void;
};

function Ask({ videoId, question, onChoose }: { videoId: string; question: FeelQuestion; onChoose: (value: string) => void }) {
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const card = useRef<HTMLDivElement>(null);

  // A new question moves into view above the composer, so it is never missed.
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    card.current?.scrollIntoView({ block: "nearest", behavior: reduced ? "instant" : "smooth" });
  }, []);

  useEffect(() => {
    if (typing) field.current?.focus();
  }, [typing]);

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    setTyping(false);
    onChoose(text);
  }

  function escape(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") setTyping(false);
  }

  return (
    <div ref={card} className="flex scroll-mb-60 flex-col gap-2.5">
      <p className="text-[15px] leading-7">{question.text}</p>
      {typing ? (
        <form aria-label={`Your answer to: ${question.text}`} className="flex items-center gap-2" onSubmit={send}>
          <input
            ref={field}
            id={`feel-answer-input-${videoId}`}
            type="text"
            aria-label="How it should feel, in your words"
            maxLength={MAX_ANSWER}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={escape}
            className="h-10 min-w-0 flex-1 rounded-full border border-line bg-white px-4 text-[14px] outline-none focus:border-stone-300"
          />
          <button type="submit" className="h-10 shrink-0 rounded-full bg-brand px-4 text-[13px] font-medium text-brand-ink hover:bg-brand-hover">Send</button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {question.options.map((option, index) => (
            <button key={option.label} id={`feel-option-${index + 1}-${videoId}`} type="button" className={`${pill} flex-col items-start`} onClick={() => onChoose(option.label)}>
              <span>{option.label}</span>
              {option.hint && <span className="text-[12px] leading-4 text-muted">{option.hint}</span>}
            </button>
          ))}
          <button id={`feel-other-${videoId}`} type="button" className={pill} onClick={() => setTyping(true)}>Something else…</button>
          <button id={`feel-decide-${videoId}`} type="button" className={pill} onClick={() => onChoose("")}>You decide</button>
        </div>
      )}
      <p className="text-[13px] leading-5 text-muted">{"I'll use my best guess if you skip this."}</p>
    </div>
  );
}

// The feel question of one video: what its vague words should mean, asked once, above its other questions.
export function VideoFeel({ video, local, onAnswer }: VideoFeelProps) {
  const [editing, setEditing] = useState(false);
  const row = feelRow({
    status: video.status, step: video.step, change: video.parent !== null,
    question: video.feelQuestion, answers: video.answers, local, editing,
  });
  if (!row) return null;

  function choose(value: string) {
    setEditing(false);
    onAnswer(value);
  }

  return (
    <section id={`feel-question-${video.id}`} aria-label="How it should feel" className="flex flex-col gap-2">
      {row.kind === "open" && <Ask videoId={video.id} question={row.question} onChoose={choose} />}
      {row.kind === "lean" && (
        <div className="flex items-center gap-3">
          <p id={`feel-lean-note-${video.id}`} className="min-w-0 text-[13px] leading-5 text-muted">Using your earlier choice: {row.label}</p>
          {row.changeable && (
            <button type="button" aria-label={`Change the feel: ${row.label}`} className="shrink-0 py-2 text-[13px] text-muted underline underline-offset-2 hover:text-ink" onClick={() => setEditing(true)}>Change</button>
          )}
        </div>
      )}
      {row.kind === "answered" && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 text-[13px] leading-5 text-muted">{row.question.text}</p>
            <div className="flex max-w-[70%] min-w-0 items-center gap-3">
              {row.changeable && (
                <button type="button" aria-label={`Change your answer to: ${row.question.text}`} className="shrink-0 py-2 text-[13px] text-muted underline underline-offset-2 hover:text-ink" onClick={() => setEditing(true)}>Change</button>
              )}
              <p className="min-w-0 rounded-2xl bg-surface px-3 py-1.5 text-[14px] leading-5 break-words">{feelAnswerText(row.answer)}</p>
            </div>
          </div>
          {row.failed && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <p role="alert" className="text-sm text-red-700">{"Couldn't save that. Try again."}</p>
              <button type="button" className={pill} onClick={() => onAnswer(row.answer)}>Try again</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
