import { Check, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { styles } from "../_lib/editor-data";
import { Dialog } from "./dialog";
import { canShare, CONSENT_TEXT, CONSENT_VERSION, exploreVideoHref } from "../_lib/explore";

type ShareDialogProps = {
  title: string;
  styleId: string | null;
  // Another version of this video is on Explore now; sharing this one takes its place.
  replacing: boolean;
  onShare: (consentVersion: string) => Promise<string>;
  onClose: () => void;
};

const secondary = "rounded-full bg-surface px-4 py-2 text-[13px] font-medium hover:bg-line disabled:opacity-60";
const primary = "rounded-full bg-brand px-4 py-2 text-[13px] font-medium text-brand-ink enabled:hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-surface disabled:text-[#a1a09b]";

export function ShareDialog({ title, styleId, replacing, onShare, onClose }: ShareDialogProps) {
  const [agreed, setAgreed] = useState(false);
  const [state, setState] = useState<"form" | "sharing">("form");
  const [shareId, setShareId] = useState<string>();
  const [error, setError] = useState("");
  const style = styles.find((item) => item.id === styleId);
  const consent = agreed ? CONSENT_VERSION : null;

  async function share() {
    if (!canShare(consent) || state !== "form") return;
    setState("sharing");
    setError("");
    try {
      setShareId(await onShare(CONSENT_VERSION));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t share your video. Try again.");
    } finally {
      setState("form");
    }
  }

  return (
    <Dialog id="share-dialog" title={shareId ? "Shared to Explore" : "Share to Explore"} onClose={() => { if (state !== "sharing") onClose(); }}>
      <div className="flex items-center gap-3 rounded-2xl bg-surface p-2.5">
        <span className="relative grid aspect-[9/16] w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-line text-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {style ? <img src={style.poster} alt="" width={48} height={85} className="size-full object-cover" /> : <Sparkles aria-hidden="true" size={16} />}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">{title}</span>
          <span className="text-xs text-muted">{style ? `${style.label} style` : "Custom look"}</span>
        </span>
      </div>
      {shareId ? (
        <>
          <p role="status" className="mt-5 flex items-start gap-2 text-sm leading-6">
            <Check aria-hidden="true" size={16} className="mt-1 shrink-0 text-brand-ink" />
            Your video is on Explore. You can remove it at any time.
          </p>
          <div className="mt-6 flex justify-end gap-2">
            <Link id="share-view" href={exploreVideoHref(shareId)} className={secondary} onClick={onClose}>View on Explore</Link>
            <button id="share-done" type="button" autoFocus className={primary} onClick={onClose}>Done</button>
          </div>
        </>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); void share(); }}>
          <p className="mt-5 text-sm leading-6 text-muted">
            Anyone can watch it on Explore and use its style for their own video.{replacing && " It takes the place of the version of this video that’s on Explore now."}
          </p>
          <label htmlFor="share-consent" className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 text-[13px] leading-5 has-[:checked]:border-stone-400">
            <input id="share-consent" type="checkbox" checked={agreed} disabled={state === "sharing"} onChange={(event) => setAgreed(event.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-[#4d7c0f]" />
            <span>{CONSENT_TEXT}</span>
          </label>
          {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
          <div className="mt-6 flex justify-end gap-2">
            <button id="share-cancel" type="button" disabled={state === "sharing"} className={secondary} onClick={onClose}>Cancel</button>
            <button id="share-confirm" type="submit" disabled={!canShare(consent) || state === "sharing"} className={primary}>
              {state === "sharing" ? "Sharing…" : "Share"}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

type UnshareDialogProps = { onConfirm: () => Promise<void>; onClose: () => void };

export function UnshareDialog({ onConfirm, onClose }: UnshareDialogProps) {
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    setRemoving(true);
    setError("");
    try {
      await onConfirm();
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t remove your video. Try again.");
      setRemoving(false);
    }
  }

  return (
    <Dialog id="unshare-dialog" title="Remove from Explore?" onClose={() => { if (!removing) onClose(); }}>
      <p className="text-sm leading-6">It leaves Explore at once. Your video stays here in your chats.</p>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button id="unshare-cancel" type="button" disabled={removing} className={secondary} onClick={onClose}>Cancel</button>
        <button id="unshare-confirm" type="button" disabled={removing} className="rounded-full bg-red-700 px-4 py-2 text-[13px] font-medium text-white hover:bg-red-800 disabled:opacity-60" onClick={() => void remove()}>
          {removing ? "Removing…" : "Remove"}
        </button>
      </div>
    </Dialog>
  );
}
