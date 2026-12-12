import { LoaderCircle, Pencil } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { NAME_LIMIT, cleanName } from "../_lib/profile";

type ProfileNameFieldProps = {
  id: string;
  name: string;
  disabled: boolean;
  onSave: (name: string) => Promise<void>;
};

export function ProfileNameField({ id, name, disabled, onSave }: ProfileNameFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const submitLock = useRef(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const inputId = `${id}-input`;
  const errorId = `${id}-error`;
  const editing = draft !== null;

  function finishEditing() {
    setDraft(null);
    setError("");
    requestAnimationFrame(() => editButton.current?.focus({ preventScroll: true }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft === null || disabled || submitLock.current) return;

    let value: string;
    try {
      value = cleanName(draft);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Enter a valid name.");
      return;
    }
    if (value === name) {
      finishEditing();
      return;
    }

    submitLock.current = true;
    setError("");
    setPending(true);
    try {
      await onSave(value);
      finishEditing();
    } catch {
      setError("Couldn’t save your name. Try again.");
    } finally {
      submitLock.current = false;
      setPending(false);
    }
  }

  return (
    <div id={id} className="mb-4">
      {editing ? <label htmlFor={inputId} className="block text-muted">Name</label> : <p className="mb-0.5 text-muted">Name</p>}
      {editing ? (
        <form id={`${id}-form`} aria-label="Edit profile name" aria-busy={pending} onSubmit={(event) => void submit(event)}>
          <div className={`flex min-h-10 w-full max-w-[294px] items-center rounded-lg bg-canvas px-2 focus-within:ring-1 focus-within:ring-stone-300 max-[380px]:flex-wrap ${error ? "ring-1 ring-red-500" : ""}`}>
            <input id={inputId} name="name" autoComplete="name" autoFocus readOnly={pending} maxLength={NAME_LIMIT}
              value={draft} placeholder="Enter your name" aria-invalid={!!error || undefined} aria-describedby={error ? errorId : undefined}
              className="h-10 min-w-0 flex-1 bg-transparent text-base font-medium outline-none placeholder:text-stone-400 max-[380px]:basis-full sm:text-[13px]/4"
              onChange={(event) => { setDraft(event.currentTarget.value); setError(""); }} />
            <div className="ml-auto flex shrink-0 items-center">
              <button id={`${id}-save`} type="submit" aria-label={pending ? "Saving name" : "Save"} disabled={disabled || pending}
                className="inline-flex h-10 min-w-[38px] items-center justify-start rounded-sm pr-2 text-[13px]/4 font-medium text-[#5ea500] enabled:hover:text-[#477900] disabled:cursor-wait">
                {pending ? <LoaderCircle aria-hidden="true" size={14} className="ml-2 motion-safe:animate-spin" /> : "Save"}
              </button>
              <button id={`${id}-cancel`} type="button" disabled={disabled || pending} onClick={finishEditing}
                className="h-10 rounded-sm pr-2 text-[13px]/4 text-stone-500 enabled:hover:text-ink disabled:opacity-60">Cancel</button>
            </div>
          </div>
          {error && <p id={errorId} role="alert" className="mt-1.5 text-xs text-red-700">{error}</p>}
        </form>
      ) : (
        <button id={`${id}-edit`} ref={editButton} type="button" aria-label="Edit name" disabled={disabled} onClick={() => setDraft(name)}
          className="group inline-flex min-h-6 max-w-full items-center gap-2 rounded-sm text-left text-[13px]/4 font-medium disabled:opacity-50">
          <span className="truncate">{name || "Add name"}</span>
          <Pencil aria-hidden="true" size={12} className="shrink-0 text-stone-500 group-hover:text-ink" />
        </button>
      )}
      <span role="status" className="sr-only">{pending ? "Saving name" : ""}</span>
    </div>
  );
}
