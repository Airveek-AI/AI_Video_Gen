"use client";

import { Camera, LoaderCircle, LogOut, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AVATAR_ACCEPT, deleteAccount, prepareAvatar } from "../_lib/profile";
import { AccountAvatar } from "./account-avatar";
import { useAccount } from "./account-provider";
import { AuthModal } from "./auth-modal";
import { Dialog } from "./dialog";
import { ProfileNameField } from "./profile-name-field";

const controls = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 py-2 text-[13px]/4 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";
const neutral = `${controls} bg-surface hover:bg-stone-200`;
const danger = `${controls} bg-red-600 text-white hover:bg-red-700`;

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function ProfileSettings() {
  const { account } = useAccount();
  return <ProfileSettingsContent key={account?.id ?? "guest"} />;
}

function ProfileSettingsContent() {
  const { account, ready, profile, profileLoading, profileError, refresh, save, logout } = useAccount();
  const router = useRouter();
  const [busy, setBusy] = useState<"name" | "avatar" | "logout" | "delete" | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [action, setAction] = useState<"confirm" | "reauth" | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (ready && !account) router.replace("/");
  }, [account, ready, router]);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    if (account && !profileLoading) title.current?.focus({ preventScroll: true });
  }, [account, profileLoading]);

  function openConfirm() {
    setConfirmation("");
    setError("");
    setNotice("");
    setNeedsCode(false);
    setAction("confirm");
  }

  async function saveName(name: string) {
    setBusy("name");
    setError("");
    setNotice("");
    try {
      await save({ name });
      setNotice("Name saved.");
    } finally {
      setBusy(null);
    }
  }

  async function changeAvatar(file: File | null | undefined) {
    if (!file || busy) return;
    setBusy("avatar");
    setError("");
    setNotice("");
    try {
      await save({ avatar: await prepareAvatar(file) });
      setNotice("Avatar saved.");
    } catch (caught) {
      setError(errorMessage(caught, "Couldn’t save your avatar."));
    } finally {
      setBusy(null);
    }
  }

  async function endSession() {
    if (busy) return;
    setBusy("logout");
    setError("");
    try {
      await logout();
      window.location.replace("/");
    } catch (caught) {
      setError(errorMessage(caught, "Couldn’t log out. Try again."));
    } finally {
      setBusy(null);
    }
  }

  async function removeAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account || confirmation !== "DELETE" || busy) return;
    setBusy("delete");
    setError("");
    try {
      const result = await deleteAccount(account.id, confirmation);
      if (result === "reauth") {
        setNeedsCode(true);
        return;
      }
      if (result === "deleted") {
        window.location.replace("/");
        return;
      }
      setError("Your session has ended. Close this window and sign in again.");
    } catch (caught) {
      setError(errorMessage(caught, "Couldn’t delete your account. Try again."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <main id="profile-settings" aria-labelledby="profile-title" className="fixed inset-0 z-40 grid place-items-center overflow-y-auto overscroll-contain bg-black/30 p-4">
      <section aria-labelledby="profile-title" className="relative w-full max-w-[600px] rounded-2xl bg-white px-5 pt-8 pb-6 text-[13px]/4 shadow-lg sm:px-6 motion-safe:animate-[auth-appear_160ms_ease-out]">
        <Link id="profile-close" href="/" scroll={false} aria-label="Close profile settings" className="absolute top-2 right-2 grid size-8 place-items-center rounded-sm text-stone-600 hover:bg-surface"><X size={16} aria-hidden="true" /></Link>
        <h1 id="profile-title" ref={title} tabIndex={-1} className="mb-6 text-center text-[15px]/5 font-semibold outline-none">Profile settings</h1>
        {!ready || !account || profileLoading ? <div role="status" className="flex min-h-28 items-center justify-center gap-2 text-muted"><LoaderCircle size={16} className="motion-safe:animate-spin" /> Loading profile…</div> : <>
          <div id="profile-details" className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 border-b border-stone-200 py-3 sm:gap-8">
            <div className="min-w-0">
              <ProfileNameField id="profile-name" name={profile.name} disabled={!!busy || !!profileError} onSave={saveName} />
              <p className="mb-1 text-muted">Email Address</p>
              <p className="font-medium break-all">{account.email}</p>
            </div>
            <div id="profile-avatar" className="flex flex-col items-center gap-2">
              <input id="avatar-picker" ref={fileInput} type="file" accept={AVATAR_ACCEPT} hidden onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                void changeAvatar(file);
              }} />
              <button id="profile-update-avatar" type="button" aria-label="Update avatar" disabled={!!busy || !!profileError} onClick={() => fileInput.current?.click()}
                className="group relative grid shrink-0 place-items-center rounded-full disabled:opacity-60">
                <AccountAvatar email={account.email} avatar={profile.avatar} size={88} />
                <span aria-hidden="true" className="absolute right-0 bottom-0 grid size-7 place-items-center rounded-full border-2 border-white bg-stone-700 text-white group-hover:bg-stone-900">
                  {busy === "avatar" ? <LoaderCircle size={13} className="motion-safe:animate-spin" /> : <Camera size={13} />}
                </span>
              </button>
              <span className="text-muted">{busy === "avatar" ? "Saving…" : "Avatar"}</span>
            </div>
          </div>
          {profileError && <p role="alert" className="mt-3 text-red-700">{profileError} <button id="profile-retry-load" type="button" onClick={refresh} className="underline">Retry</button></p>}
          {notice && <p role="status" className="mt-3 text-muted">{notice}</p>}
          {error && action === null && <p role="alert" className="mt-3 text-red-700">{error}</p>}
          <div id="profile-actions" className="mt-6 flex flex-wrap items-center justify-between gap-2">
            <button id="profile-delete" type="button" className={danger} disabled={!!busy} onClick={openConfirm}><Trash2 size={16} aria-hidden="true" />Delete My Account</button>
            <button id="profile-logout" type="button" className={neutral} disabled={!!busy} onClick={() => void endSession()}><LogOut size={16} aria-hidden="true" />{busy === "logout" ? "Logging out…" : "Logout"}</button>
          </div>
        </>}
      </section>
      {action === "confirm" && <Dialog id="delete-dialog" title="Delete My Account" onClose={() => { if (!busy) setAction(null); }}>
        <p className="text-sm text-muted">This permanently deletes your Airveek account, saved profile, and all your videos. You’ll be signed out on all devices.</p>
        {needsCode ? <>
          <p role="status" className="mt-3 text-sm">Verify your email with a new code before deleting your account.</p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button id="delete-reauth-cancel" type="button" className={neutral} onClick={() => setAction(null)}>Cancel</button>
            <button id="delete-verify-email" type="button" className={neutral} onClick={() => { setAction("reauth"); setConfirmation(""); setNeedsCode(false); }}>Verify email</button>
          </div>
        </> : <form id="delete-form" aria-label="Confirm account deletion" className="mt-4" onSubmit={(event) => void removeAccount(event)}>
          <label htmlFor="confirm-account-delete" className="mb-2 block text-sm">Type DELETE to confirm</label>
          <input id="confirm-account-delete" value={confirmation} onChange={(event) => setConfirmation(event.currentTarget.value)}
            maxLength={6} disabled={!!busy} autoComplete="off" className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-base focus:outline-2 focus:outline-ink" />
          {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button id="profile-delete-cancel" type="button" className={neutral} disabled={!!busy} onClick={() => setAction(null)}>Cancel</button>
            <button id="profile-delete-submit" type="submit" className={danger} disabled={confirmation !== "DELETE" || !!busy}>{busy === "delete" ? "Deleting…" : "Permanently delete"}</button>
          </div>
        </form>}
      </Dialog>}
      {action === "reauth" && account && <AuthModal mode="login" fixedEmail={account.email}
        onClose={() => setAction(null)} onVerified={() => setAction("confirm")} />}
    </main>
  );
}
