import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { isAskingQuestions, isPlanned, isWaitingForAnswers } from "../_lib/video-progress";
import { planQuestions, type AnswerEntry, type FirstKey, type PlanItem, type QuestionKey, type QuestionRow } from "../_lib/video-questions";
import type { Video } from "../_lib/videos";

const pill = "inline-flex min-h-10 items-center rounded-full border border-line bg-white px-4 py-2 text-left text-[14px] leading-5 hover:bg-surface disabled:opacity-50";
const DECIDE = "You decide";
const MAX_ANSWER = 200;

type VideoQuestionsProps = {
  video: Pick<Video, "id" | "status" | "step" | "answers" | "questions">;
  firstKeys: FirstKey[];
  local: Partial<Record<QuestionKey, AnswerEntry>>;
  onAnswer: (key: QuestionKey, value: string) => void;
};

function Answered({ item, onChange, onRetry }: { item: Extract<PlanItem, { kind: "answered" }>; onChange: () => void; onRetry: (row: QuestionRow) => void }) {
  const { row } = item;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-[13px] leading-5 text-muted">{row.text}</p>
        <div className="flex max-w-[70%] min-w-0 items-center gap-3">
          {item.changeable && !row.failed && (
            <button type="button" aria-label={`Change your answer to: ${row.text}`} className="shrink-0 py-2 text-[13px] text-muted underline underline-offset-2 hover:text-ink" onClick={onChange}>Change</button>
          )}
          <p className="min-w-0 rounded-2xl bg-surface px-3 py-1.5 text-[14px] leading-5 break-words">{row.answer || DECIDE}</p>
        </div>
      </div>
      {row.failed && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <p role="alert" className="text-sm text-red-700">{"Couldn't save that. Try again."}</p>
          <button type="button" className={pill} onClick={() => onRetry(row)}>Try again</button>
        </div>
      )}
    </div>
  );
}

function Open({ item, onChoose }: { item: Extract<PlanItem, { kind: "open" }>; onChoose: (value: string) => void }) {
  const { row } = item;
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const question = useRef<HTMLDivElement>(null);

  // A new question moves into view above the composer, so it is never missed.
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    question.current?.scrollIntoView({ block: "nearest", behavior: reduced ? "instant" : "smooth" });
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
    <div ref={question} className="flex scroll-mb-60 flex-col gap-3">
      {item.intro && <p className="text-[13px] leading-5 text-muted">While I work on your video, a few quick questions. Tap an answer or skip.</p>}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 text-[15px] leading-7">
            {item.lead && <span className="block text-[13px] leading-5 text-muted">{item.lead}</span>}
            {row.text}
          </p>
          <span className="shrink-0 text-xs text-muted tabular-nums">{item.position}</span>
        </div>
        {typing ? (
          <form aria-label={`Your answer to: ${row.text}`} className="flex items-center gap-2" onSubmit={send}>
            <input
              ref={field}
              type="text"
              aria-label="Your answer"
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
            {row.options.map((option) => (
              <button key={option} type="button" className={pill} onClick={() => onChoose(option)}>{option}</button>
            ))}
            <button type="button" className={pill} onClick={() => setTyping(true)}>Something else…</button>
            <button type="button" className={pill} onClick={() => onChoose("")}>{DECIDE}</button>
          </div>
        )}
        {item.guess && <p className="text-[13px] leading-5 text-muted">{"I'll use my best guess if you skip these."}</p>}
      </div>
    </div>
  );
}

// The questions of one video, one at a time, as assistant messages under its progress card.
export function VideoQuestions({ video, firstKeys, local, onAnswer }: VideoQuestionsProps) {
  const [editing, setEditing] = useState<QuestionKey | null>(null);
  const items = planQuestions({
    status: video.status,
    planned: isPlanned(video.step),
    asking: isAskingQuestions(video.step),
    waiting: isWaitingForAnswers(video.step),
    firstKeys,
    questions: video.questions,
    answers: video.answers,
    local,
    editing,
  });
  if (items.length === 0) return null;

  function choose(key: QuestionKey, value: string) {
    setEditing(null);
    onAnswer(key, value);
  }

  return (
    <section id={`video-questions-${video.id}`} aria-label="Questions about your video" className="flex flex-col gap-3">
      {items.map((item) => (
        <div key={item.row.key} className="flex flex-col gap-2">
          {item.kind === "answered" ? (
            <Answered item={item} onChange={() => setEditing(item.row.key)} onRetry={(row) => onAnswer(row.key, row.answer ?? "")} />
          ) : (
            <Open item={item} onChoose={(value) => choose(item.row.key, value)} />
          )}
        </div>
      ))}
    </section>
  );
}
