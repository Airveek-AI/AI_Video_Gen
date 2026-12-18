import { Clapperboard, LoaderCircle, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  checkReference, createTemplate, errorText, listTemplates, MAX_NAME, POLL_MS, runActive, statusLabel, TEAM_HEADING_ID, TEAM_TEMPLATES_PATH,
  type Category, type TeamTemplate,
} from "../_lib/team-templates";

const pill = "inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-medium whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50";
const field = "h-10 w-full rounded-lg border border-line bg-white px-3 text-base outline-none focus:outline-2 focus:outline-ink md:text-sm";

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; categories: Category[]; templates: TeamTemplate[] };

export function TemplateList({ userId }: { userId: string }) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [round, setRound] = useState(0);
  const [adding, setAdding] = useState(false);
  const busy = load.status === "ready" && load.templates.some((item) => runActive(item.run));

  useEffect(() => {
    let current = true;
    listTemplates(userId).then(
      (data) => { if (current) setLoad({ status: "ready", categories: data.categories, templates: data.templates }); },
      () => { if (current) setLoad((previous) => (previous.status === "ready" ? previous : { status: "error" })); },
    );
    return () => { current = false; };
  }, [userId, round]);

  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setRound((value) => value + 1), POLL_MS);
    return () => clearTimeout(timer);
  }, [busy, round]);

  const categoryName = (id: string) => (load.status === "ready" ? load.categories.find((item) => item.id === id)?.name : undefined) ?? id;

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h1 id={TEAM_HEADING_ID} className="text-2xl font-medium tracking-[-0.03em]">Templates</h1>
        <button id="template-new" type="button" aria-expanded={adding} aria-controls="template-new-form" onClick={() => setAdding((value) => !value)}
          className={`${pill} bg-brand text-brand-ink hover:bg-brand-hover`}><Plus aria-hidden="true" size={16} />New template</button>
      </div>
      <p className="mt-1 text-sm text-muted">Upload a reference video and Claude turns it into a style the whole app can use.</p>
      {adding && load.status === "ready" && <NewTemplate userId={userId} categories={load.categories} onClose={() => setAdding(false)} />}
      {load.status === "loading" && (
        <ul aria-hidden="true" className="mt-6 grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-4 md:gap-x-4">
          {Array.from({ length: 4 }, (_, index) => <li key={index} className="aspect-[9/16] animate-pulse rounded-xl bg-surface motion-reduce:animate-none" />)}
        </ul>
      )}
      {load.status === "error" && (
        <p role="alert" className="mt-8 text-sm text-muted">Couldn’t load templates. <button id="team-templates-retry" type="button" className="underline hover:text-ink" onClick={() => { setLoad({ status: "loading" }); setRound((value) => value + 1); }}>Try again</button></p>
      )}
      {load.status === "ready" && load.templates.length === 0 && <p id="team-templates-empty" className="mt-10 text-center text-sm text-muted">No templates yet. Add your first one with a reference video.</p>}
      {load.status === "ready" && load.templates.length > 0 && (
        <ul id="team-templates-list" className="mt-6 grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-4 md:gap-x-4 md:gap-y-8">
          {load.templates.map((item) => {
            const working = runActive(item.run);
            return (
              <li key={item.id} className="min-w-0">
                <Link id={`template-card-${item.slug}`} href={`${TEAM_TEMPLATES_PATH}?id=${item.id}`} className="group block rounded-xl outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
                  <span className="relative block aspect-[9/16] overflow-hidden rounded-xl bg-surface">
                    {item.poster
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={item.poster} alt="" width={360} height={640} loading="lazy" draggable={false} className="size-full object-cover" />
                      : <span className="grid size-full place-items-center text-muted"><Clapperboard aria-hidden="true" size={24} /></span>}
                    {working && <span className="absolute inset-x-2 bottom-2 inline-flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-xs"><LoaderCircle aria-hidden="true" size={13} className="animate-spin motion-reduce:animate-none" />{statusLabel(item)}</span>}
                  </span>
                  <span className="mt-2 block truncate text-sm font-medium">{item.name}</span>
                  <span className="flex items-center gap-1.5 text-xs text-muted">
                    <span className="truncate">{categoryName(item.category)}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`shrink-0 ${item.status === "published" ? "text-brand-ink" : ""}`}>{working ? "Working" : statusLabel(item)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function NewTemplate({ userId, categories, onClose }: { userId: string; categories: Category[]; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [category, setCategory] = useState(categories.some((item) => item.id === "other") ? "other" : categories[0]?.id ?? "other");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [step, setStep] = useState<"upload" | "start">("upload");
  const controller = useRef<AbortController | null>(null);
  const running = progress !== null;

  useEffect(() => () => controller.current?.abort(), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (running) return;
    const trimmed = name.trim();
    if (!trimmed || [...trimmed].length > MAX_NAME) return setError(`Give it a name of 1 to ${MAX_NAME} characters.`);
    if (!file) return setError("Choose a reference video.");
    const problem = checkReference(file);
    if (problem) return setError(problem);
    setError("");
    setProgress(0);
    setStep("upload");
    const abort = new AbortController();
    controller.current = abort;
    const made: { id: string | null } = { id: null };
    try {
      made.id = await createTemplate(userId, { name: trimmed, category, file }, (fraction) => { setProgress(fraction); if (fraction >= 1) setStep("start"); }, abort.signal, (created) => { made.id = created; });
    } catch (failure) {
      if (abort.signal.aborted) return;
      setProgress(null);
      setError(failure instanceof Error ? failure.message : errorText(""));
      // The template exists as a draft; its page lets the team try again.
      if (made.id) router.push(`${TEAM_TEMPLATES_PATH}?id=${made.id}`);
      return;
    }
    router.push(`${TEAM_TEMPLATES_PATH}?id=${made.id}`);
  }

  return (
    <form id="template-new-form" aria-label="New template" onSubmit={(event) => void submit(event)} className="mt-6 flex max-w-[520px] flex-col gap-4 rounded-2xl border border-line bg-white p-4 md:p-5">
      <div>
        <label htmlFor="template-new-name" className="mb-1.5 block text-[13px] font-medium">Name</label>
        <input id="template-new-name" value={name} maxLength={MAX_NAME} disabled={running} autoComplete="off" onChange={(event) => setName(event.currentTarget.value)} className={field} />
      </div>
      <div>
        <label htmlFor="template-new-category" className="mb-1.5 block text-[13px] font-medium">Category</label>
        <select id="template-new-category" value={category} disabled={running} onChange={(event) => setCategory(event.currentTarget.value)} className={field}>
          {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="template-new-file" className="mb-1.5 block text-[13px] font-medium">Reference video</label>
        <input id="template-new-file" type="file" accept="video/mp4,video/quicktime,video/webm,video/x-m4v,.mp4,.mov,.webm,.m4v" disabled={running}
          onChange={(event) => { setFile(event.currentTarget.files?.[0] ?? null); setError(""); }} className="block w-full text-sm file:mr-3 file:h-9 file:cursor-pointer file:rounded-full file:border-0 file:bg-surface file:px-4 file:text-[13px] file:font-medium hover:file:bg-line" />
        <p className="mt-1 text-xs text-muted">mp4, mov, webm or m4v, up to 300 MB.</p>
      </div>
      {running && (
        <div id="template-upload" role="progressbar" aria-label={step === "start" ? "Starting the style" : "Uploading the reference video"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((progress ?? 0) * 100)}>
          <div className="h-2 overflow-hidden rounded-full bg-surface"><div className="h-full rounded-full bg-brand-ink transition-[width] motion-reduce:transition-none" style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} /></div>
          <p className="mt-1.5 text-xs text-muted">{step === "start" ? "Starting the style…" : `Uploading ${Math.round((progress ?? 0) * 100)}%`}</p>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex justify-end gap-2">
        <button id="template-new-cancel" type="button" className={`${pill} bg-surface hover:bg-line`} onClick={() => { controller.current?.abort(); onClose(); }}>Cancel</button>
        <button id="template-new-submit" type="submit" disabled={running} className={`${pill} bg-brand text-brand-ink hover:bg-brand-hover`}>{running ? "Working…" : "Create template"}</button>
      </div>
    </form>
  );
}
