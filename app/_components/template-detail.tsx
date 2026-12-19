import { ArrowLeft, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  activeRun, canUnpublish, editTemplate, errorText, getTemplate, latestRun, listTemplates, MAX_NAME, MAX_REQUEST, POLL_MS, publishTemplate,
  runActive, runExtract, runLabel, runTweak, setTemplateNiches, setTemplateStatus, MAX_NICHES, TEAM_HEADING_ID, TEAM_TEMPLATES_PATH,
  type Category, type Niche, type TeamDetail, type TeamRole,
} from "../_lib/team-templates";

const pill = "inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-medium whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50";
const field = "h-10 w-full rounded-lg border border-line bg-white px-3 text-base outline-none focus:outline-2 focus:outline-ink md:text-sm";
const dateText = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

type Load = { status: "loading" } | { status: "missing" } | { status: "error" } | { status: "ready"; detail: TeamDetail };

function when(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : dateText.format(date);
}

export function TemplateDetail({ userId, role, id }: { userId: string; role: TeamRole; id: string }) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [categories, setCategories] = useState<Category[]>([]);
  const [niches, setNiches] = useState<Niche[]>([]);
  // The industries ticked but not saved yet; null while nothing was changed.
  const [pickedNiches, setPickedNiches] = useState<string[] | null>(null);
  const [round, setRound] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState<"" | "save" | "tweak" | "publish" | "status" | "retry" | "niches">("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [request, setRequest] = useState("");
  const [name, setName] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const detail = load.status === "ready" ? load.detail : null;
  const working = !!detail && !!activeRun(detail.runs);
  const refresh = () => setRound((value) => value + 1);

  useEffect(() => {
    let current = true;
    getTemplate(userId, id).then(
      (next) => { if (current) setLoad({ status: "ready", detail: next }); },
      (failure: unknown) => {
        if (!current) return;
        const missing = typeof failure === "object" && failure !== null && "code" in failure && failure.code === "not_found";
        setLoad((previous) => (previous.status === "ready" ? previous : { status: missing ? "missing" : "error" }));
      },
    );
    return () => { current = false; };
  }, [userId, id, round]);

  useEffect(() => {
    let current = true;
    listTemplates(userId).then((data) => { if (current) { setCategories(data.categories); setNiches(data.niches); } }, () => undefined);
    return () => { current = false; };
  }, [userId]);

  useEffect(() => {
    if (!working) return;
    const timer = setTimeout(refresh, POLL_MS);
    return () => clearTimeout(timer);
  }, [working, round]);

  async function act(kind: typeof busy, work: () => Promise<void>, done = "") {
    setBusy(kind);
    setError("");
    setNotice("");
    try {
      await work();
      if (done) setNotice(done);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : errorText(""));
    } finally {
      setBusy("");
      refresh();
    }
  }

  if (load.status === "loading") return <div role="status" className="mt-6 h-64 animate-pulse rounded-2xl bg-surface motion-reduce:animate-none"><h1 id={TEAM_HEADING_ID} className="sr-only">Template</h1><span className="sr-only">Loading</span></div>;
  if (!detail) {
    return (
      <div className="mt-10 flex flex-col items-center gap-3 text-center">
        <h1 id={TEAM_HEADING_ID} className="text-lg font-medium">{load.status === "missing" ? "That template was not found" : "Couldn’t load this template"}</h1>
        {load.status === "error" && <button id="template-retry-load" type="button" className={`${pill} bg-white hover:bg-line`} onClick={() => { setLoad({ status: "loading" }); refresh(); }}>Try again</button>}
        <Link id="template-missing-back" href={TEAM_TEMPLATES_PATH} className={`${pill} bg-white hover:bg-line`}>Back to templates</Link>
      </div>
    );
  }

  const newest = detail.versions[0] ?? null;
  const selected = detail.versions.find((version) => version.n === picked) ?? newest;
  const run = latestRun(detail.runs);
  const live = selected !== null && selected.n === detail.liveVersion && detail.status === "published";
  const nameValue = name ?? detail.name;
  const categoryValue = category ?? detail.category;
  const dirty = nameValue.trim() !== detail.name || categoryValue !== detail.category;
  const categoryOptions = categories.some((item) => item.id === detail.category) ? categories : [...categories, { id: detail.category, name: detail.category }];

  function save(event: FormEvent) {
    event.preventDefault();
    const trimmed = nameValue.trim();
    if (!trimmed || [...trimmed].length > MAX_NAME) return setError(`Give it a name of 1 to ${MAX_NAME} characters.`);
    void act("save", async () => {
      await editTemplate(userId, id, { ...(trimmed !== detail?.name ? { name: trimmed } : {}), ...(categoryValue !== detail?.category ? { category: categoryValue } : {}) });
      setName(null);
      setCategory(null);
    }, "Saved.");
  }

  const savedNiches = detail.niches;
  const nicheValue = pickedNiches ?? savedNiches;
  const nichesDirty = pickedNiches !== null && (pickedNiches.length !== savedNiches.length || pickedNiches.some((item) => !savedNiches.includes(item)));
  // An industry that was removed from the list stays visible while the template still has it, so it can be unticked.
  const nicheOptions = [...niches, ...savedNiches.filter((id) => !niches.some((item) => item.id === id)).map((id): Niche => ({ id, name: id, moves: "" }))];

  function toggleNiche(id: string) {
    setPickedNiches(nicheValue.includes(id) ? nicheValue.filter((item) => item !== id) : nicheValue.length < MAX_NICHES ? [...nicheValue, id] : nicheValue);
  }

  function saveNiches(event: FormEvent) {
    event.preventDefault();
    if (!nichesDirty || !pickedNiches) return;
    void act("niches", async () => {
      await setTemplateNiches(userId, id, pickedNiches);
      setPickedNiches(null);
    }, "Industries saved.");
  }

  function tweak(event: FormEvent) {
    event.preventDefault();
    const text = request.trim();
    if (!text || !selected || working) return;
    void act("tweak", async () => {
      await runTweak(userId, id, text, selected.n);
      setRequest("");
      setPicked(null);
    });
  }

  return (
    <>
      <Link id="template-back" href={TEAM_TEMPLATES_PATH} className="-ml-2 inline-flex h-9 items-center gap-1.5 self-start rounded-full px-2 text-[13px] text-muted hover:bg-surface hover:text-ink">
        <ArrowLeft aria-hidden="true" size={15} />Templates
      </Link>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 id={TEAM_HEADING_ID} className="text-2xl font-medium tracking-[-0.03em] [overflow-wrap:anywhere]">{detail.name}</h1>
        <span className={`text-[13px] ${detail.status === "published" ? "text-brand-ink" : "text-muted"}`}>
          {detail.status === "published" ? `Live${detail.liveVersion ? ` · v${detail.liveVersion}` : ""}` : detail.status === "archived" ? "Archived" : "Draft"}
        </span>
      </div>

      <div className="mt-6 grid gap-8 md:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <section aria-label="Preview" className="flex flex-col gap-3">
          <div className="relative mx-auto aspect-[9/16] w-full max-w-[320px] overflow-hidden rounded-2xl bg-surface">
            {selected?.preview
              ? <video id="template-preview" key={selected.n} src={selected.preview} poster={selected.poster ?? undefined} controls playsInline loop preload="metadata" className="size-full object-cover" />
              : <div className="grid size-full place-items-center p-4 text-center text-sm text-muted">{working ? "The preview is on its way." : "No preview yet."}</div>}
          </div>
          {selected && <p className="text-center text-xs text-muted">Version {selected.n}{live ? " · live" : ""}</p>}
        </section>

        <div className="flex min-w-0 flex-col gap-8">
          <section id="template-run" aria-label="Progress" aria-live="polite">
            {run && (
              <div className={`flex items-start gap-2.5 rounded-xl p-3.5 text-sm ${run.status === "failed" ? "bg-red-50 text-red-800" : "bg-surface"}`}>
                {runActive(run) && <LoaderCircle aria-hidden="true" size={16} className="mt-0.5 shrink-0 animate-spin motion-reduce:animate-none" />}
                <div className="min-w-0">
                  <p className="font-medium">{run.kind === "tweak" ? "Change" : "Style from the reference video"}</p>
                  <p className="[overflow-wrap:anywhere]">{runLabel(run)}</p>
                  {run.kind === "tweak" && run.request && <p className="mt-1 text-xs text-muted [overflow-wrap:anywhere]">“{run.request}”</p>}
                  {run.status === "failed" && run.kind === "extract" && (
                    <button id="template-extract-retry" type="button" disabled={busy !== ""} onClick={() => void act("retry", () => runExtract(userId, id))}
                      className="mt-2 text-[13px] font-medium underline">Try again</button>
                  )}
                </div>
              </div>
            )}
            {!run && <p className="text-sm text-muted">No runs yet.</p>}
          </section>

          <section aria-label="Actions" className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              <button id="template-publish" type="button" disabled={!selected?.preview || live || working || busy !== ""}
                onClick={() => selected && void act("publish", () => publishTemplate(userId, id, selected.n), `Version ${selected.n} is live.`)}
                className={`${pill} bg-brand text-brand-ink hover:bg-brand-hover`}>{live ? "This version is live" : "Publish this version"}</button>
              {canUnpublish(role) && detail.status === "published" && (
                <button id="template-unpublish" type="button" disabled={busy !== ""} onClick={() => void act("status", () => setTemplateStatus(userId, id, "draft"), "Taken out of the gallery.")}
                  className={`${pill} bg-surface hover:bg-line`}>Unpublish</button>
              )}
            </div>
            {notice && <p role="status" className="text-sm text-brand-ink">{notice}</p>}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          </section>

          <form id="template-tweak" aria-label="Ask for a change" onSubmit={tweak} className="flex flex-col gap-2">
            <label htmlFor="template-tweak-input" className="text-[13px] font-medium">Ask for a change</label>
            <textarea id="template-tweak-input" value={request} maxLength={MAX_REQUEST} rows={2} placeholder="For example: bigger captions" disabled={!selected || working}
              onChange={(event) => setRequest(event.currentTarget.value)}
              className="w-full resize-none rounded-lg border border-line bg-white px-3 py-2 text-base outline-none focus:outline-2 focus:outline-ink md:text-sm" />
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted">{selected ? `Starts from version ${selected.n}.` : "Wait for the first preview."}</p>
              <button id="template-tweak-send" type="submit" disabled={!request.trim() || !selected || working || busy !== ""} className={`${pill} bg-ink text-white hover:bg-stone-700`}>
                {busy === "tweak" ? "Sending…" : "Send"}
              </button>
            </div>
          </form>

          <form id="template-rename" aria-label="Name and category" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="template-name" className="mb-1.5 block text-[13px] font-medium">Name</label>
              <input id="template-name" value={nameValue} maxLength={MAX_NAME} autoComplete="off" onChange={(event) => setName(event.currentTarget.value)} className={field} />
            </div>
            <div>
              <label htmlFor="template-category" className="mb-1.5 block text-[13px] font-medium">Category</label>
              <select id="template-category" value={categoryValue} onChange={(event) => setCategory(event.currentTarget.value)} className={field}>
                {categoryOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2 sm:flex sm:justify-end">
              <button id="template-rename-save" type="submit" disabled={!dirty || busy !== ""} className={`${pill} bg-surface hover:bg-line`}>{busy === "save" ? "Saving…" : "Save"}</button>
            </div>
          </form>

          <form id="template-industries" aria-label="Industries" onSubmit={saveNiches} className="flex flex-col gap-2">
            <fieldset className="min-w-0">
              <legend className="text-[13px] font-medium">Industries</legend>
              <p className="mt-0.5 text-xs text-muted">Up to {MAX_NICHES}. Creators filter the style library by industry.</p>
              {nicheOptions.length === 0 ? <p className="mt-2 text-sm text-muted">No industries are set up yet.</p> : (
                <div className="mt-2 flex flex-wrap gap-2">
                  {nicheOptions.map((item) => {
                    const on = nicheValue.includes(item.id);
                    const full = !on && nicheValue.length >= MAX_NICHES;
                    return (
                      <label key={item.id} className={`relative inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-[13px] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink ${on ? "border-ink bg-ink text-white" : "border-line bg-white hover:bg-surface"} ${full ? "cursor-not-allowed opacity-50" : ""}`}>
                        <input id={`template-niche-${item.id}`} type="checkbox" checked={on} disabled={full} onChange={() => toggleNiche(item.id)} className="sr-only" />
                        <span>{item.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </fieldset>
            <div className="flex items-center justify-between gap-2">
              <p role="status" className="text-xs text-muted">{nicheValue.length} of {MAX_NICHES} picked</p>
              <button id="template-niches-save" type="submit" disabled={!nichesDirty || busy !== ""} className={`${pill} bg-surface hover:bg-line`}>{busy === "niches" ? "Saving…" : "Save industries"}</button>
            </div>
          </form>

          <section aria-labelledby="template-versions-heading">
            <h2 id="template-versions-heading" className="text-[13px] font-medium">Versions</h2>
            {detail.versions.length === 0 ? <p className="mt-2 text-sm text-muted">No versions yet.</p> : (
              <ul id="template-versions" className="mt-2 flex flex-col gap-1">
                {detail.versions.map((version) => (
                  <li key={version.n}>
                    <button id={`template-version-${version.n}`} type="button" aria-pressed={selected?.n === version.n} onClick={() => setPicked(version.n)}
                      className={`flex w-full min-w-0 items-baseline gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface ${selected?.n === version.n ? "bg-surface" : ""}`}>
                      <span className="shrink-0 font-medium">v{version.n}</span>
                      <span className="min-w-0 flex-1 truncate text-muted">{version.request || (version.kind === "extract" ? "From the reference video" : "Change")}</span>
                      {version.n === detail.liveVersion && detail.status === "published" && <span className="shrink-0 text-xs text-brand-ink">Live</span>}
                      <span className="hidden shrink-0 text-xs text-muted sm:inline">{when(version.createdAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
