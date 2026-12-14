"use client";

import { PanelLeft, Upload, Zap } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { presets, tutorialUrl, type VideoStyle } from "../_lib/editor-data";
import { fileKey, isMedia } from "../_lib/media";
import { checkDraft } from "../_lib/video-rules";
import { sendVideo } from "../_lib/videos";
import type { AccountMenuAction } from "./account-menu";
import { useAccount } from "./account-provider";
import { AuthModal } from "./auth-modal";
import { Composer } from "./composer";
import { CreditsBalance } from "./credits-balance";
import { Dialog, ModalSurface } from "./dialog";
import { EditorSidebar } from "./editor-sidebar";
import { AllStyles, Gallery } from "./style-gallery";
import { Tutorial } from "./tutorial";
import { UpgradeModal } from "./upgrade-modal";
import { useMobileComposer } from "./use-mobile-composer";
import { useVideos } from "./use-videos";
import { VideoView } from "./video-view";

type Modal = "styles" | "tutorial" | "media" | "login" | "signup" | "sidebar" | "upgrade" | "credits";
const pillClass = "inline-flex h-10 items-center justify-center rounded-full px-4 text-[13px] font-medium whitespace-nowrap";
const brandClass = "bg-brand text-brand-ink hover:bg-brand-hover";

export function Editor({ brand, active }: { brand: ReactNode; active: boolean }) {
  const [prompt, setPrompt] = useState("");
  const [activePreset, setActivePreset] = useState<string>();
  const [style, setStyle] = useState<VideoStyle>();
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState("");
  const [modal, setModal] = useState<Modal | null>(null);
  const { account, ready, profile, logout } = useAccount();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const signedIn = account !== null;
  const accountId = account?.id;
  const list = useVideos(accountId);
  const [selectedId, setSelectedId] = useState<string>();
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const uploadController = useRef<AbortController | null>(null);
  const uploading = uploadProgress !== null;
  const [uploadingId, setUploadingId] = useState<string>();
  // The composer already shows this one; its row would read as an unfinished upload.
  const videos = list.videos.filter((video) => video.id !== uploadingId);
  const openVideo = selectedId ? videos.find((video) => video.id === selectedId) : undefined;
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const sidebarId = "sidebar-drawer";
  const [drawerClosing, setDrawerClosing] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(true);
  const sidebarTitle = "drawer-title";
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const pageScroll = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const composerDock = useRef<HTMLDivElement>(null);
  useMobileComposer(shell, composerDock);

  // An account change or sign-out must not keep uploading into the previous account.
  useEffect(() => {
    uploadController.current?.abort();
  }, [accountId]);

  useEffect(() => {
    if (uploadProgress === null) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uploadProgress]);

  useEffect(() => {
    if (modal !== "sidebar") return;
    const desktop = window.matchMedia("(min-width: 48rem)");
    const dismiss = () => {
      if (desktop.matches) setModal((current) => current === "sidebar" ? null : current);
    };
    dismiss();
    desktop.addEventListener("change", dismiss);
    return () => desktop.removeEventListener("change", dismiss);
  }, [modal]);

  function openDrawer() {
    setDrawerClosing(false);
    setModal("sidebar");
  }

  function dismissDrawer() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setModal(null);
    else setDrawerClosing(true);
  }

  function addFiles(incoming: FileList | null) {
    const all = Array.from(incoming ?? []);
    const media = all.filter(isMedia);
    setFileError(media.length !== all.length ? "Choose a video, image, or audio file." : "");
    if (!media.length) return;
    setFiles((current) => [...new Map([...current, ...media].map((file) => [fileKey(file), file])).values()]);
    setModal(null);
  }

  function focusComposer(scrollToTop = false) {
    if (window.matchMedia("(width < 48rem)").matches) return;
    requestAnimationFrame(() => {
      input.current?.focus({ preventScroll: true });
      if (scrollToTop && pageScroll.current?.scrollTop) {
        pageScroll.current.scrollTo({
          top: 0,
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        });
      }
    });
  }

  function chooseStyle(item: VideoStyle) {
    if (uploading) return;
    setStyle((current) => current?.id === item.id ? undefined : item);
    setModal(null);
    focusComposer(true);
  }

  function choosePreset(preset: (typeof presets)[number]) {
    if (uploading) return;
    setActivePreset(preset.title);
    setPrompt(preset.prompt);
    focusComposer(true);
  }

  function resetDraft() {
    setPrompt("");
    setActivePreset(undefined);
    setStyle(undefined);
    setFiles([]);
    setFileError("");
    pageScroll.current?.scrollTo({ top: 0 });
  }

  function startNewVideo() {
    if (uploading) return;
    resetDraft();
    setSelectedId(undefined);
    setModal(null);
    focusComposer();
  }

  function selectVideo(id: string) {
    setSelectedId(id);
    setModal(null);
    pageScroll.current?.scrollTo({ top: 0 });
  }

  async function send() {
    if (uploadController.current) return;
    const problem = checkDraft({ prompt, files });
    if (problem) {
      setFileError(problem);
      return;
    }
    if (!ready) return;
    if (!account) {
      setModal("signup");
      return;
    }

    const controller = new AbortController();
    uploadController.current = controller;
    setFileError("");
    setUploadProgress(0);
    try {
      const id = await sendVideo({ userId: account.id, prompt, style: style?.id, files, signal: controller.signal, onCreated: setUploadingId, onProgress: setUploadProgress });
      resetDraft();
      setSelectedId(id);
      list.refresh();
    } catch (error) {
      // Cancelling keeps the draft and shows nothing.
      if (!controller.signal.aborted) setFileError(error instanceof Error ? error.message : "Something went wrong. Try again.");
    } finally {
      uploadController.current = null;
      setUploadingId(undefined);
      setUploadProgress(null);
    }
  }

  const close = () => setModal(null);

  async function accountAction(action: AccountMenuAction) {
    if (action !== "logout") {
      setModal(action);
      return;
    }
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError(false);
    try {
      await logout();
      resetDraft();
      setModal("login");
    } catch {
      setLogoutError(true);
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div id="video-editor" ref={shell} className="relative flex h-dvh min-h-0 overflow-hidden [--dock-offset:calc(max(1rem,env(safe-area-inset-bottom))+var(--keyboard-inset,0px))]">
      {account && (
        <aside id="sidebar" aria-label="Sidebar" className={`hidden shrink-0 border-r border-white/65 motion-safe:transition-[width] motion-safe:duration-300 md:block ${sidebarCollapsed ? "w-[53px]" : "w-[289px]"}`}>
          <EditorSidebar scope="sidebar" brand={brand} email={account.email} name={profile.name} avatar={profile.avatar} onNewVideo={startNewVideo} loggingOut={loggingOut} onAccountAction={(action) => void accountAction(action)} collapsed={sidebarCollapsed} newVideoDisabled={uploading} videos={videos} videosStatus={list.status} selectedVideoId={openVideo?.id} onSelectVideo={selectVideo} onRetryVideos={list.refresh} onToggle={() => setSidebarCollapsed((collapsed) => !collapsed)} />
        </aside>
      )}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <header id="editor-header" className="relative z-30 flex h-16 shrink-0 items-center justify-between gap-2 pr-4 pl-[18px] md:px-5">
          {signedIn ? <>
            <div className="flex items-center gap-2 md:hidden">
              <button id="editor-open-sidebar" type="button" aria-label="Open sidebar" aria-haspopup="dialog" aria-expanded={modal === "sidebar"} aria-controls={modal === "sidebar" ? sidebarId : undefined} onClick={openDrawer} className="-ml-2 grid size-9 place-items-center rounded-full text-stone-500 hover:bg-stone-200">
                <PanelLeft aria-hidden="true" size={18} />
              </button>
              <span className="[&_svg]:h-[17px] [&_svg]:w-[104px]">{brand}</span>
            </div>
            <button id="open-upgrade" type="button" onClick={() => setModal("upgrade")} className="ml-auto inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-[13px]/4 font-normal whitespace-nowrap text-[oklch(0.681_0.162_75.834)] transition-colors hover:bg-amber-100/60">
              <Zap aria-hidden="true" size={16} className="fill-amber-400 stroke-amber-400" /> Upgrade
            </button>
          </> : <>
            <Link id="editor-home-link" href="/" aria-label="Back to home" className="[&_svg]:w-[117px]">{brand}</Link>
            <div className="flex items-center gap-2 md:gap-3">
              <button id="open-login" type="button" className={`${pillClass} bg-surface hover:bg-line`} onClick={() => setModal("login")}>Log in</button>
              <button id="open-signup" type="button" className={`${pillClass} ${brandClass}`} onClick={() => setModal("signup")}>Sign up</button>
            </div>
          </>}
        </header>
        {logoutError && <p role="alert" className="absolute top-16 right-4 z-30 max-w-[min(22rem,calc(100%-2rem))] rounded-lg bg-white px-4 py-3 text-[13px] text-red-700 shadow-md">Couldn’t finish signing out. If you’re still signed in, try again.</p>}
        <div
          id="editor-scroll"
          ref={pageScroll}
          role="region"
          aria-label="Editor page"
          tabIndex={0}
          className="relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-y-none outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink pb-[calc(var(--composer-height,113px)+var(--dock-offset)+1rem)] [scrollbar-width:none] md:pb-0 md:[scrollbar-gutter:stable_both-edges] md:[scrollbar-width:auto] before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-full before:bg-[radial-gradient(circle,var(--color-line)_1px,transparent_1px)] before:bg-size-[12px_12px] before:opacity-75 md:before:opacity-60 before:[mask-image:radial-gradient(ellipse_78%_48%_at_50%_48%,black,transparent)] md:before:[mask-image:radial-gradient(ellipse_45%_45%_at_50%_45%,black,transparent)] before:[mask-repeat:no-repeat]"
        >
          <div id="editor-main" role={active ? "main" : undefined} aria-labelledby={active ? (openVideo ? "video-heading" : "editor-heading") : undefined} className={`relative mx-auto flex w-full max-w-[552px] shrink-0 flex-col px-4 pt-6 md:max-w-[672px] md:gap-10 md:pt-16 md:pb-20 ${signedIn ? "pb-10" : "pb-[46px]"}`}>
            {openVideo && accountId && <VideoView key={openVideo.id} video={openVideo} userId={accountId} onDeleted={(id) => { setSelectedId((current) => current === id ? undefined : current); setFileError(""); list.refresh(); }} />}
            <h1 id="editor-heading" hidden={openVideo !== undefined} className={`mx-auto max-w-60 text-center text-[32px] leading-none text-balance md:max-w-none md:text-[40px] md:leading-[1.05] ${signedIn ? "font-medium tracking-[-0.03em] md:tracking-[-0.047em]" : "font-semibold tracking-[-0.052em] md:whitespace-nowrap"}`}>Create a <em className="font-normal not-italic">video</em> worth posting</h1>
            <div ref={composerDock} hidden={openVideo !== undefined} className="fixed right-4 bottom-(--dock-offset) left-[18px] z-20 md:static md:z-auto">
              <Composer prompt={prompt} setPrompt={(value) => { setPrompt(value); setActivePreset(undefined); }} style={style} files={files} fileError={fileError} input={input}
                onChooseFiles={() => picker.current?.click()} onAddMedia={() => setModal("media")} onDropFiles={addFiles}
                onRemoveStyle={() => { setStyle(undefined); focusComposer(); }}
                onRemoveFile={(file) => setFiles((current) => current.filter((entry) => fileKey(entry) !== fileKey(file)))}
                uploadProgress={uploadProgress} onCancelUpload={() => uploadController.current?.abort()} onSend={() => void send()}
              />
            </div>
          </div>
          <div hidden={openVideo !== undefined}>
            <Gallery activePreset={activePreset} onPreset={choosePreset} onViewAll={() => setModal("styles")} selected={style} onSelect={chooseStyle} />
          </div>
        </div>
        {!signedIn && tutorialOpen && <Tutorial onOpen={() => setModal("tutorial")} onDismiss={() => setTutorialOpen(false)} />}
      </div>
      <input id="attachment-picker" hidden ref={picker} type="file" multiple accept="video/*,audio/*,image/*" onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} />
      {modal === "styles" && <Dialog id="styles-dialog" title="All styles" wide onClose={close}><AllStyles selected={style} onSelect={chooseStyle} /></Dialog>}
      {modal === "tutorial" && <Dialog id="tutorial-dialog" title="Watch the editing tutorial" wide onClose={close}><video id="editor-tutorial-video" aria-label="Video editing tutorial" className="w-full rounded-xl bg-black" controls playsInline autoPlay poster="/tutorial.webp" src={tutorialUrl} /><p className="mt-3 text-sm text-muted">2 min tutorial · <a id="editor-tutorial-direct-link" className="underline" href={tutorialUrl}>Open video directly</a></p></Dialog>}
      {modal === "media" && <Dialog id="media-dialog" title="Add media" onClose={close}>
        <button id="editor-choose-media-files" type="button" className="flex w-full flex-col items-center gap-2 rounded-2xl border border-dashed border-neutral-400 px-3 py-8 text-sm hover:bg-canvas" onClick={() => picker.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); addFiles(event.dataTransfer.files); }}>
          <Upload size={22} /><strong>Choose media or drop files here</strong><span className="text-[13px] text-muted">Video, audio, and images</span>
        </button>
        {fileError && <p className="mt-2 text-sm text-red-700" role="alert">{fileError}</p>}
      </Dialog>}
      {account && modal === "sidebar" && (
        <ModalSurface id={sidebarId} labelledBy={sidebarTitle} onClose={dismissDrawer}
          onMotionEnd={(event) => { if (drawerClosing && event.currentTarget === event.target) close(); }}
          className={`fixed inset-y-0 right-auto left-0 m-0! h-dvh max-h-none w-3/4 overflow-hidden rounded-none! p-0 shadow-xl md:hidden ${drawerClosing ? "animate-[sidebar-exit_240ms_ease-in-out_both]" : "motion-safe:animate-[sidebar-enter_300ms_ease-in-out_both]"}`}>
          <h2 id={sidebarTitle} className="sr-only">Sidebar</h2>
          <EditorSidebar scope="mobile-sidebar" brand={brand} email={account.email} name={profile.name} avatar={profile.avatar} onNewVideo={startNewVideo} loggingOut={loggingOut} onAccountAction={(action) => void accountAction(action)} drawer onToggle={dismissDrawer} onProfileOpen={close} newVideoDisabled={uploading} videos={videos} videosStatus={list.status} selectedVideoId={openVideo?.id} onSelectVideo={selectVideo} onRetryVideos={list.refresh} />
        </ModalSurface>
      )}
      {signedIn && modal === "upgrade" && <UpgradeModal onClose={close} />}
      {signedIn && modal === "credits" && <Dialog id="credits-dialog" title="Credits" onClose={close}><CreditsBalance /></Dialog>}
      {(modal === "login" || modal === "signup") && <AuthModal key={modal} mode={modal} onClose={close} onVerified={() => {
        close();
        requestAnimationFrame(() => pageScroll.current?.focus({ preventScroll: true }));
      }} />}
    </div>
  );
}
