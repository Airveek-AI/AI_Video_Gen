"use client";

import { Compass, PanelLeft, PanelRight, SlidersHorizontal, X, Zap } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { presets, styles, tutorialUrl, type VideoStyle } from "../_lib/editor-data";
import { parseAddress, type Screen } from "../_lib/chat-address";
import { dismissNudge, EXPLORE_PATH, EXPLORE_VIDEO_PATH, getExplore, isShareId, myShares, shareVideo, unshareVideo, type ExploreShare } from "../_lib/explore";
import { PROFILE_PATH } from "../_lib/profile";
import { TEAM_TEMPLATES_PATH } from "../_lib/team-templates";
import { fileKey, isMedia } from "../_lib/media";
import { dismissTutorial, isTutorialDismissed, videoFileProblem } from "../_lib/upload-health";
import { OWN_ACCEPT, checkOwnFile, removeOwnStyle, retryOwnStyle } from "../_lib/own-styles";
import { bringsDraftStyleBack, chatStyle, draftStyleToKeep, keepDraftStyle, keptDraftStyle, STYLE_STARTING_TEXT, styleNow, styleSendProblem, withoutLink, type StyleLink } from "../_lib/style-choice";
import { checkDraft, isActive, MAX_CHANGE, mediaType, sendWhileBusyText, videoErrorText, type VideoQuality } from "../_lib/video-rules";
import { branchOf, canChangeFrom, changeBase, changeFinished, chatDefaults, chatIdOf, chatsOf, failedChangeOf, versionNumber, versionRows } from "../_lib/video-chats";
import { answerIsOn, isSettingQuestion, setAnswer, settleAnswer, type AnswerStore, type QuestionKey } from "../_lib/video-questions";
import { answerVideo, changeVideo, deleteVideo, sendVideo, warmEngine, type Video } from "../_lib/videos";
import { isWholeFilm, targetLabel, type Ask, type ChangeSpec, type ChangeSpecV2 } from "../_lib/edit-tray";
import { foldTyped, specOf, type Note } from "../_lib/notes";
import { changeProgressOf } from "../_lib/video-progress";
import type { AccountMenuAction } from "./account-menu";
import { useAccount } from "./account-provider";
import { AuthModal } from "./auth-modal";
import { ChatAddress } from "./chat-address";
import { Composer } from "./composer";
import { CreditsBalance } from "./credits-balance";
import { Dialog, ModalSurface } from "./dialog";
import { EditSettingsButton, EditSettingsPanel } from "./edit-settings";
import { EditorSidebar } from "./editor-sidebar";
import { ExploreView } from "./explore-view";
import { ShareDialog, UnshareDialog } from "./share-dialog";
import { Gallery } from "./style-gallery";
import { warmLivePlayer } from "../_lib/live-warm";
import { useEditorDark } from "../_lib/editor-look";
import { useChatEditor } from "./use-chat-editor";
import { useEditSettings } from "./use-edit-settings";
import { useTeamRole } from "./use-team-role";
import { useTemplates } from "./use-templates";
import { TeamTemplates } from "./team-templates";
import { Tutorial } from "./tutorial";
import { UpgradeModal } from "./upgrade-modal";
import { useMobileComposer } from "./use-mobile-composer";
import { useOwnStyles } from "./use-own-styles";
import { useStyleMaker, type StyleInput } from "./use-style-maker";
import { useVideos } from "./use-videos";
import { PENDING_ID, VideoConversation, type Turn } from "./video-conversation";

const sessionStore = () => window.sessionStorage;
const subscribeNever = () => () => undefined;

// The editor's screens (player, timeline, guide) load when a creator opens the editor, and are fetched in idle time once a finished video is in the chat.
const loadChatEditor = () => import("./chat-editor");
const ChatEditor = dynamic(() => loadChatEditor().then((module) => module.ChatEditor), {
  ssr: false,
  loading: () => <p role="status" className="p-4 text-[13px] text-muted">Loading the editor…</p>,
});

// The style picker (two sides: your own reference and the library) loads the first time it opens.
const StylePicker = dynamic(() => import("./style-picker").then((module) => module.StylePicker), { ssr: false });

type Modal = "styles" | "tutorial" | "login" | "signup" | "sidebar" | "settings" | "upgrade" | "credits";
// The chat is open by its root's id, and local turns are the ones this session sent that the list may not have yet.
type Conversation = { owner: string; root: string | undefined; turns: Turn[] };
const noTurns: Turn[] = [];
const noFiles: File[] = [];
const withLocal = (live: Video, local?: Turn): Turn => ({ ...live, key: local?.key ?? live.id, seconds: local?.seconds, previewFile: local?.previewFile });
const changeTurnOf = (previous: Conversation | undefined, owner: string, key: string, change: (item: Turn) => Turn): Conversation | undefined =>
  previous?.owner === owner ? { ...previous, turns: previous.turns.map((item) => (item.key === key ? change(item) : item)) } : previous;
const noShares: ExploreShare[] = [];
const noKeys: ReadonlySet<string> = new Set();
// The settings panel opens by itself only on a wide screen, so the chat keeps its room on a small laptop.
const wideQuery = "(min-width: 90rem)";
const watchWide = (notify: () => void) => {
  const query = window.matchMedia(wideQuery);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};
const isWide = () => window.matchMedia(wideQuery).matches;
const neverWide = () => false;
type StyleSource = { id: string; title: string | null; removed: boolean };

const pillClass = "inline-flex h-10 items-center justify-center rounded-full px-4 text-[13px] font-medium whitespace-nowrap";
const brandClass = "bg-brand text-brand-ink hover:bg-brand-hover";

export function Editor({ brand, active }: { brand: ReactNode; active: boolean }) {
  const [prompt, setPrompt] = useState("");
  const [activePreset, setActivePreset] = useState<string>();
  const [pickedStyle, setStyle] = useState<VideoStyle>();
  const [styleSource, setStyleSource] = useState<StyleSource>();
  const path = usePathname().replace(/\/$/, "");
  const exploreView = path === EXPLORE_PATH ? "list" : path === EXPLORE_VIDEO_PATH ? "video" : null;
  const onExplore = exploreView !== null;
  const onTeam = path === TEAM_TEMPLATES_PATH;
  // Pages drawn in place of the chat: no composer, no chat selection.
  const offHome = onExplore || onTeam;
  const [quality, setQuality] = useState<VideoQuality>("normal");
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState("");
  const [modal, setModal] = useState<Modal | null>(null);
  const { account, ready, profile, logout } = useAccount();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const signedIn = account !== null;
  const accountId = account?.id;
  const team = useTeamRole(accountId);
  const list = useVideos(accountId);
  const templates = useTemplates();
  const own = useOwnStyles(accountId, modal === "styles" || pickedStyle?.own === true);
  const maker = useStyleMaker(accountId, own);
  // The picked style as the lists know it now: its name and picture, and whether the creator's own is still being made.
  const styleKnown = styleNow(pickedStyle, {
    templates: templates.list.templates, templatesReady: templates.status === "ready",
    own: own.styles, ownFresh: own.fresh, uploadingId: maker.job?.kind === "upload" ? maker.job.id : null,
  });
  const style = styleKnown?.style;
  // Counts the picks, so a style that takes a moment to start never replaces a later pick.
  const stylePicks = useRef(0);
  // Something on this page chose the style (or none). A style brought back after a refresh is not a choice: a chat's own style wins over it.
  const [styleChosen, setStyleChosen] = useState(false);
  // The account the style on screen belongs to. The first one gets the style of its unsent message back; another one starts without.
  const [styleOwner, setStyleOwner] = useState<string>();
  if (styleOwner !== accountId) {
    setStyleOwner(accountId);
    if (styleOwner !== undefined) setStyle(undefined);
    else if (accountId && bringsDraftStyleBack({ picked: styleChosen, at: parseAddress(window.location.pathname, window.location.search, PROFILE_PATH).at })) {
      setStyle(keptDraftStyle(sessionStore, accountId, styles));
    }
  }
  const [conversation, setConversation] = useState<Conversation>();
  const current = conversation?.owner === accountId ? conversation : undefined;
  const turns = current?.turns ?? noTurns;
  const draftStyle = draftStyleToKeep({ account: accountId, onStart: current === undefined, style: pickedStyle });
  const draftOwner = useRef<string | undefined>(undefined);
  useEffect(() => {
    // Until someone is signed in, nothing is known about what was kept. After that, signing out clears it.
    if (accountId || draftOwner.current) keepDraftStyle(sessionStore, accountId, draftStyle);
    draftOwner.current = accountId;
  }, [accountId, draftStyle]);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const uploadController = useRef<AbortController | null>(null);
  const [uploadingId, setUploadingId] = useState<string>();
  // The turn whose file is being sent, and the creator's answers per turn (saved or still on their way).
  const [uploadKey, setUploadKey] = useState<string>();
  const [answers, setAnswers] = useState<AnswerStore>({});
  // The first thing the creator does ends the automatic opening of an active video.
  const [touched, setTouched] = useState(false);
  // Chats made on this page, and a count of what the creator opened: the address needs both (see ChatAddress).
  const [madeChats, setMadeChats] = useState<ReadonlySet<string>>(noKeys);
  const [steps, setSteps] = useState(0);
  const takeStep = () => setSteps((count) => count + 1);
  // The address is followed from the second render on: by then the router is listening to the history.
  const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false);
  const turnCount = useRef(0);
  // One change request at a time: the composer and Apply both reach `sendChange`.
  const changeInFlight = useRef(false);
  const answering = useRef(new Set<string>());
  // The composer already shows this one; its row would read as an unfinished upload.
  const videos = useMemo(() => list.videos.filter((video) => video.id !== uploadingId), [list.videos, uploadingId]);
  const chats = useMemo(() => chatsOf(videos), [videos]);
  const openRoot = current?.root;
  const editSettings = useEditSettings(accountId, openRoot);
  const saveSettings = editSettings.save;
  // Turns (by key) that were sent while the creator had no saved settings: they ask about captions and music.
  const [askSettings, setAskSettings] = useState<ReadonlySet<string>>(noKeys);
  const wide = useSyncExternalStore(watchWide, isWide, neverWide);
  const [settingsPref, setSettingsPref] = useState<boolean>();
  const settingsOpen = settingsPref ?? wide;
  // The open chat shows every version the list has, so new versions appear by themselves. Local turns not in it are shown after.
  const shown = useMemo<Turn[]>(() => {
    const openChat = chats.find((chat) => chat.id === openRoot);
    const liveById = new Map(videos.map((video) => [video.id, video]));
    const localById = new Map(turns.map((turn) => [turn.id, turn]));
    const chatIds = new Set(openChat?.videos.map((video) => video.id));
    return [
      ...(openChat?.videos ?? []).map((video) => withLocal(video, localById.get(video.id))),
      ...turns.filter((turn) => !chatIds.has(turn.id)).map((turn) => {
        const live = liveById.get(turn.id);
        return live ? withLocal(live, turn) : turn;
      }),
    ];
  }, [chats, videos, openRoot, turns]);
  const inChat = shown.length > 0;
  const uploading = uploadProgress !== null;
  // A version the creator picked in the history starts the next change, if it can still be changed; otherwise the newest finished one.
  const [changeFrom, setChangeFrom] = useState<string>();
  const newestBase = changeBase(shown, uploading);
  const picked = changeFrom && changeFrom !== newestBase?.id && canChangeFrom(shown, changeFrom, uploading) ? shown.find((turn) => turn.id === changeFrom) : undefined;
  const base = picked ?? newestBase;
  const pickedChat = picked ? chats.find((chat) => chat.id === chatIdOf(picked)) : undefined;
  const changeTarget = picked && pickedChat ? { label: `v${versionNumber(picked, pickedChat)}`, onClear: () => setChangeFrom(undefined) } : undefined;
  const changing = shown.some((turn) => turn.parent !== null && isActive(turn.status));
  const busy = shown.some((turn) => isActive(turn.status));
  const selectedId = inChat && !offHome ? openRoot : undefined;
  // The chat editor (timeline, player). Its state lives here so the composer and the panels can share it.
  const editor = useChatEditor({
    userId: accountId, videos: shown, busy,
    label: (video) => { const chat = chats.find((item) => item.id === chatIdOf(video)); return chat ? `v${versionNumber(video, chat)}` : ""; },
  });
  const inEditor = editor.base !== null && !offHome;
  const editorDark = useEditorDark();
  const [announce, setAnnounce] = useState("");
  const wasBusy = useRef(false);
  // The version the change being made was sent from: a creator still on it when the change finishes is taken to the new version.
  const changeMadeFrom = useRef<string | null>(null);
  const editorOpenId = editor.openId;
  const editorSync = editor.syncId;
  const editorClose = editor.close;
  const editorLanded = editor.landed;
  const editorEarlyId = editor.earlyId;
  // When the change being made is finished, the editor opens the new version, or offers it when another version was opened meanwhile (see changeFinished).
  const newestDone = shown.findLast((turn) => turn.status === "done");
  // The new version offered, on the version it was offered on; it goes once the creator opens it or moves to another version.
  const [offer, setOffer] = useState<{ id: string; label: string; on: string } | null>(null);
  const goToVersion = useCallback((id: string) => {
    editorLanded(id);
    editorSync(id);
    setChangeFrom(id);
  }, [editorLanded, editorSync]);
  useEffect(() => {
    const was = wasBusy.current;
    wasBusy.current = busy;
    const finish = changeFinished({ was, busy, openId: editorOpenId, earlyId: editorEarlyId, newestDoneId: newestDone?.id ?? null, fromId: changeMadeFrom.current });
    if (!finish) return;
    if (finish.kind === "final-ready") {
      setAnnounce("The final file is ready");
      return;
    }
    const chat = newestDone ? chats.find((item) => item.id === chatIdOf(newestDone)) : undefined;
    const label = chat && newestDone ? `v${versionNumber(newestDone, chat)}` : "The new version";
    if (finish.kind === "open") {
      goToVersion(finish.id);
      setAnnounce(`${label} is ready`);
      return;
    }
    setOffer({ id: finish.id, label, on: editorOpenId ?? "" });
    setAnnounce(`${label} is ready`);
  }, [busy, editorOpenId, editorEarlyId, newestDone, chats, goToVersion]);
  const offered = offer && offer.on === editorOpenId && offer.id !== editorOpenId ? offer : null;
  const openOffered = useCallback(() => {
    if (!offered) return;
    goToVersion(offered.id);
    setOffer(null);
    setAnnounce("");
  }, [offered, goToVersion]);
  const activeTurn = shown.findLast((turn) => isActive(turn.status));
  const nextLabel = `v${shown.filter((turn) => turn.status === "done").length + 1}`;
  const changePercent = activeTurn ? changeProgressOf(activeTurn.status, activeTurn.step).percent : 100;
  // "Making v2 · Rendering your change · about 20 s left"; in line, it says what it waits for.
  const wholeFilm = editor.applied?.ops.some(isWholeFilm) ?? false;
  const secondsLeft = Math.max(5, Math.ceil(((100 - changePercent) / 100) * (wholeFilm ? 60 : 30) / 5) * 5);
  const editorProgress = !activeTurn ? undefined
    : activeTurn.status === "queued" ? `Making ${nextLabel} · Waiting for the editor to be free`
    : `Making ${nextLabel}${activeTurn.step ? ` · ${activeTurn.step}` : ""} · about ${secondsLeft} s left`;
  const editorVersions = useMemo(() => {
    if (!base) return [];
    const mine = shown.filter((turn) => chatIdOf(turn) === chatIdOf(base));
    return versionRows(mine).filter((row) => row.video.status === "done").map((row) => ({ video: row.video, number: row.number }));
  }, [shown, base]);
  const labelOfId = (id: string) => {
    const video = shown.find((turn) => turn.id === id);
    const chat = video ? chats.find((item) => item.id === chatIdOf(video)) : undefined;
    return video && chat ? `v${versionNumber(video, chat)}` : "the earlier version";
  };
  // The newest change made from the version being edited, when it failed (an older failure that was tried again since does not count).
  const failedChange = failedChangeOf(shown, editor.base?.id, PENDING_ID);
  function openEditor(id: string) {
    setChangeFrom(id);
    setAnnounce("");
    setTouched(true);
    // Moving to another version while the editor is open keeps the same step, so Back leaves the editor.
    if (editor.openId === null) takeStep();
    editor.open(id);
  }

  // ----- the chat editor's chip, starters, Apply and warm pings -----
  const [trayHost, setTrayHost] = useState<HTMLElement | null>(null);
  const [applying, setApplying] = useState(false);
  // Set at once (state only re-renders later), so a double click, Enter twice or Try again twice sends one change.
  const applyingNow = useRef(false);
  const editorTimeline = editor.timeline;
  const editorReady = inEditor && editor.status === "ready" && !editor.readOnly;
  const noteNumber = editor.selectedNote ? editor.notes.findIndex((note) => note.id === editor.selectedNote) + 1 : 0;
  const chipLabel = !editorReady ? null : noteNumber > 0 ? `Note ${noteNumber}` : editor.target && editorTimeline ? targetLabel(editor.target, editorTimeline) : null;
  const editorTray = editor.notes;
  const editorSelection = editor.selection;
  const editorTarget = editor.target;

  // Once a finished video can be edited, the editor's code is fetched while the browser is idle, so opening it is instant.
  const canEditSomething = shown.some((turn) => turn.status === "done" && turn.changeable);
  useEffect(() => {
    if (!canEditSomething) return;
    // The editor's code, and the live player's shared files (hidden, once), are fetched while the browser is idle.
    const warm = () => { void loadChatEditor(); warmLivePlayer(); };
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(warm, { timeout: 5000 });
      return () => window.cancelIdleCallback(handle);
    }
    const timer = window.setTimeout(warm, 2000);
    return () => window.clearTimeout(timer);
  }, [canEditSomething]);

  // One ping on open, then every 2 minutes (warmEngine itself sends at most one per 2 minutes, and only while the tab is visible),
  // and one on each selection or tray change.
  useEffect(() => {
    if (!accountId || !inEditor) return;
    void warmEngine(accountId);
    const timer = window.setInterval(() => void warmEngine(accountId), 120_000);
    return () => window.clearInterval(timer);
  }, [accountId, inEditor]);
  useEffect(() => {
    if (accountId && inEditor && (editorSelection || editorTray.length > 0)) void warmEngine(accountId);
  }, [accountId, inEditor, editorSelection, editorTray]);

  function openEditSettings() {
    if (window.matchMedia("(width < 48rem)").matches) setModal("settings");
    else if (inEditor) setRailsInEditor((rails) => ({ ...rails, settings: true }));
    else setSettingsPref(true);
  }

  // The guide sends the creator to the chat box; with text, the box starts with it.
  function askAI(text?: string) {
    if (text !== undefined) setPrompt(text);
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  }

  // Sends the tray and the draft as one change: the draft is the ask (with the chip as its target), the tray the quick edits.
  // `again` is a failed change's notes and ask, sent once more as they were (Try again).
  async function applyEdits(again?: { notes: Note[]; ask: Ask | null }) {
    // A version still being made takes notes but not Apply: its final file is what the next version is made from.
    if (!editorReady || applying || applyingNow.current || editor.finalPending || !editor.base || !editorTimeline) return;
    const parent = shown.find((turn) => turn.id === editor.base?.id);
    if (!parent) return;
    const text = prompt.trim();
    const folded = again ?? foldTyped(editor.notes, editor.selectedNote, text ? { text, target: editorTarget } : null);
    const made = specOf(editorTimeline.plan, folded.notes, folded.ask);
    if (!made.spec) {
      setFileError(made.error);
      return;
    }
    applyingNow.current = true;
    setApplying(true);
    try {
      const sent = await sendChange(parent, made.text, made.spec);
      if (sent) {
        editor.markApplied(folded.ask, folded.notes);
        editor.clear();
        editor.clearSelection();
      }
    } finally {
      applyingNow.current = false;
      setApplying(false);
    }
  }
  // Try again after a failed change: the same notes go again, once. They are back in the list first, so a refused send keeps them there.
  function retryChange() {
    if (applyingNow.current) return;
    const back = editor.restoreApplied();
    if (back) void applyEdits(back);
  }
  // The creator's videos on Explore, one per chat.
  const [shares, setShares] = useState<{ owner: string; list: ExploreShare[] }>();
  const shareList = shares && shares.owner === accountId ? shares.list : noShares;
  const sharedChats = useMemo(() => new Set(shareList.map((share) => share.family)), [shareList]);
  const [shareTarget, setShareTarget] = useState<{ owner: string; video: Video; replacing: boolean }>();
  const [unshareTarget, setUnshareTarget] = useState<{ owner: string; share: ExploreShare }>();
  const [pendingDelete, setPendingDelete] = useState<{ owner: string; id: string }>();
  const deleteTarget = pendingDelete?.owner === accountId ? pendingDelete : undefined;
  const deleteVersions = deleteTarget ? branchOf(videos, deleteTarget.id).length - 1 : 0;
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deleteOwner = useRef(accountId);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  // The editor is a workspace: both rails start folded so it gets the whole window. The creator can still open them there.
  const [railsInEditor, setRailsInEditor] = useState({ nav: false, settings: false });
  const navCollapsed = inEditor ? !railsInEditor.nav : sidebarCollapsed;
  const settingsShown = inEditor ? railsInEditor.settings : settingsOpen;
  const sidebarId = "sidebar-drawer";
  const [drawerClosing, setDrawerClosing] = useState(false);
  const [tutorialClosed, setTutorialClosed] = useState(false);
  // The card stays away once dismissed, also after a reload (hidden on the server, shown after the browser has answered).
  const tutorialDismissed = useSyncExternalStore(subscribeNever, () => isTutorialDismissed(window.localStorage), () => true);
  const tutorialOpen = !tutorialClosed && !tutorialDismissed;
  const sidebarTitle = "drawer-title";
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const styleFile = useRef<HTMLInputElement>(null);
  const pageScroll = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const composerDock = useRef<HTMLDivElement>(null);
  const firstDockTop = useRef<number | undefined>(undefined);
  useMobileComposer(shell, composerDock);

  useLayoutEffect(() => {
    const previousTop = firstDockTop.current;
    firstDockTop.current = undefined;
    const dock = composerDock.current;
    if (!dock || previousTop === undefined || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const distance = previousTop - dock.getBoundingClientRect().top;
    if (Math.abs(distance) < 1) return;
    const animation = dock.animate([{ transform: `translateY(${distance}px)` }, { transform: "translateY(0)" }], {
      duration: 340, easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    });
    return () => animation.cancel();
  }, [inChat]);

  function measureDock() {
    firstDockTop.current = composerDock.current?.getBoundingClientRect().top;
  }

  // Only a new turn or an opened chat moves the page; status polls do not reach this effect.
  const lastId = shown.at(-1)?.id;
  useLayoutEffect(() => {
    const scroller = pageScroll.current;
    const target = lastId ? document.getElementById(`chat-turn-${lastId}`) : null;
    if (!scroller || !inChat || !target) return;
    const top = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 24;
    scroller.scrollTo({ top });
  }, [lastId, inChat]);

  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    myShares(accountId).then((list) => { if (alive) setShares({ owner: accountId, list }); }, () => {});
    return () => { alive = false; };
  }, [accountId]);

  // An account change or sign-out must not keep uploading into the previous account.
  useEffect(() => {
    uploadController.current?.abort();
    deleteOwner.current = accountId;
  }, [accountId]);

  const sendingFile = uploadProgress !== null || maker.job?.kind === "upload";
  useEffect(() => {
    if (!sendingFile) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [sendingFile]);

  // Answers go to the server once their video has an id. A failed save stays on screen with a retry.
  useEffect(() => {
    if (!accountId || !list.questions) return;
    for (const turn of shown) {
      if (turn.id === PENDING_ID) continue;
      const entries = answers[turn.key] ?? {};
      for (const key of Object.keys(entries) as QuestionKey[]) {
        const entry = entries[key];
        if (entry?.state !== "sending") continue;
        const flight = `${turn.id}|${key}|${entry.value}`;
        if (answering.current.has(flight)) continue;
        answering.current.add(flight);
        const { value } = entry;
        // Captions and music are settings of the chat: they flip the switches in the panel instead of joining the video's answers.
        const saving = isSettingQuestion(key) ? saveSettings({ [key]: answerIsOn(value) }, chatIdOf(turn)) : answerVideo(accountId, turn.id, { [key]: value });
        saving
          .then(() => setAnswers((previous) => settleAnswer(previous, turn.key, key, value, "saved")))
          .catch(() => setAnswers((previous) => settleAnswer(previous, turn.key, key, value, "failed")))
          .finally(() => answering.current.delete(flight));
      }
    }
  }, [answers, shown, accountId, list.questions, saveSettings]);

  useEffect(() => {
    if (modal !== "sidebar" && modal !== "settings") return;
    const desktop = window.matchMedia("(min-width: 48rem)");
    const dismiss = () => {
      if (desktop.matches) setModal((current) => current === modal ? null : current);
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
    setTouched(true);
    const all = Array.from(incoming ?? []);
    const media = all.filter(isMedia);
    setFileError(media.length !== all.length ? "Choose a video, image, or audio file." : "");
    if (!media.length || uploading) return;
    // Videos must open in this browser (or look like a real video container) before they are added.
    void Promise.all(media.map(async (file) => (mediaType(file)?.startsWith("video/") ? await videoFileProblem(file) : null))).then((problems) => {
      const problem = problems.find((item) => item !== null);
      const good = media.filter((_, index) => problems[index] === null);
      if (problem) setFileError(problem);
      if (!good.length) return;
      setFiles((current) => [...new Map([...current, ...good].map((file) => [fileKey(file), file])).values()]);
      setModal(null);
    });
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

  function pickStyle(next: VideoStyle | undefined) {
    stylePicks.current += 1;
    setStyleChosen(true);
    maker.clearProblem();
    setFileError("");
    setStyleSource(undefined);
    setStyle(next);
  }

  // A style made from a link or a file is the style of the message from its first moment, also while it is being made.
  // Resolves to whether it was started. `replaces` is a failed style it takes the place of.
  async function startStyle(input: StyleInput, replaces?: { id: string }): Promise<boolean> {
    setTouched(true);
    if (!accountId) {
      setModal("signup");
      return false;
    }
    setFileError("");
    const before = pickedStyle;
    const pick = stylePicks.current;
    let made: string | undefined;
    const result = await maker.start(input, (next) => {
      made = next.id;
      if (stylePicks.current === pick) {
        setStyleChosen(true);
        setStyleSource(undefined);
        setStyle(next);
      }
      if (replaces) void removeOwnStyle(accountId, replaces.id).then(() => own.forget(replaces.id), () => undefined);
    });
    if (result === "cancelled") setStyle((current) => (current && current.id === made ? before : current));
    return result === "started";
  }

  async function startFromLink(link: StyleLink) {
    if (await startStyle({ url: link.url })) setPrompt((text) => withoutLink(text, link.raw));
  }

  // "Upload the file" under the message, after a link that could not be used: the new style takes the failed one's place and name.
  function takeStyleFile(file: File | undefined) {
    if (!file) return;
    const problem = checkOwnFile(file);
    setFileError(problem);
    if (problem) return;
    const failed = styleKnown?.state === "failed" ? styleKnown.own : undefined;
    void startStyle({ file, name: failed?.name }, failed);
  }

  async function retryStyle() {
    const failed = styleKnown?.own;
    if (!failed || !accountId) return;
    setFileError("");
    try {
      await retryOwnStyle(accountId, failed.id);
    } catch (failure) {
      setFileError(failure instanceof Error ? failure.message : "Something went wrong. Try again.");
    }
    own.refresh();
  }

  // "Use this style" on Explore opens the start screen with `?style_source=<shareId>&style=<styleId>`.
  function applyStyleSource(source: string, styleId: string | null) {
    setTouched(true);
    pickStyle(styles.find((item) => item.id === styleId));
    // An old or broken link still picks the style; only a real share is counted as a use.
    if (!isShareId(source)) return;
    setStyleSource({ id: source, title: null, removed: false });
    getExplore(source).then(
      (item) => setStyleSource((current) => current?.id === source ? { id: source, title: item?.title ?? null, removed: !item } : current),
      () => {},
    );
  }

  // Apply in the style picker: a style, or none ("Chosen for you").
  function applyStyle(next: VideoStyle | undefined) {
    if (uploading) return;
    setTouched(true);
    pickStyle(next);
    setModal(null);
    focusComposer(true);
  }

  function chooseStyle(item: VideoStyle) {
    if (uploading) return;
    setTouched(true);
    // Picking the picked style again keeps it; clearing it is an action of its own.
    if (item.id !== style?.id) pickStyle(item);
    setModal(null);
    focusComposer(true);
  }

  function choosePreset(preset: (typeof presets)[number]) {
    if (uploading) return;
    setTouched(true);
    setActivePreset(preset.title);
    setPrompt(preset.prompt);
    focusComposer(true);
  }

  function resetDraft({ keepStyle = false, keepWords = false } = {}) {
    if (!keepWords) setPrompt("");
    setActivePreset(undefined);
    if (keepStyle) setStyleSource(undefined);
    else pickStyle(undefined);
    setFiles([]);
    setFileError("");
  }

  // The next message in a chat starts with the chat's style and quality; the creator can change them in the composer.
  function adoptChat(chatVideos: readonly Video[], keepStyle = false) {
    const defaults = chatDefaults(chatVideos);
    if (!defaults) return;
    if (!keepStyle) pickStyle(chatStyle(defaults.style, styles));
    setQuality(defaults.quality);
  }

  function openStart(keep?: { keepStyle: boolean; keepWords: boolean }) {
    if (uploading) return;
    if (editor.openId) editorClose();
    setTouched(true);
    takeStep();
    if (inChat) measureDock();
    resetDraft(keep);
    setConversation(undefined);
    setModal(null);
    pageScroll.current?.scrollTo({ top: 0 });
    focusComposer();
  }
  const startNewVideo = () => openStart();

  // Opens a chat by its root id: every version of it is shown, and new ones come in by themselves.
  function selectChat(id: string) {
    const chat = chats.find((item) => item.id === id);
    if (!chat || !accountId || uploading) return;
    // Picking the open chat from its editor only closes the editor; anything else is a step of its own.
    if (editor.openId && current?.root === id && !offHome) editorClose();
    else {
      if (editor.openId) editorClose();
      takeStep();
    }
    setTouched(true);
    if (!inChat) measureDock();
    if (current?.root !== id) {
      resetDraft();
      adoptChat(chat.videos);
      setConversation({ owner: accountId, root: id, turns: [] });
    } else {
      document.getElementById(`chat-turn-${chat.newest.id}`)?.scrollIntoView({ block: "nearest" });
    }
    setModal(null);
  }

  // Shows what the address says: after a load, a link, Back or Forward (ChatAddress decides).
  function showScreen(screen: Screen, keepDraft: boolean) {
    if (editor.openId && screen.at !== "edit") editorSync(null);
    const root = screen.at === "start" ? undefined : screen.at === "chat" ? screen.id : screen.chat;
    if (root !== current?.root || (root === undefined && conversation)) {
      if (inChat !== (root !== undefined)) measureDock();
      if (!keepDraft) resetDraft();
      if (root === undefined || !accountId) setConversation(undefined);
      else {
        // A style picked while the page was still loading is newer than the chat's.
        adoptChat(chatsOf(list.videos).find((chat) => chat.id === root)?.videos ?? [], keepDraft && styleChosen && pickedStyle !== undefined);
        setConversation({ owner: accountId, root, turns: [] });
      }
    }
    if (screen.at === "edit") {
      setTouched(true);
      setChangeFrom(screen.id);
      editorSync(screen.id);
    }
  }

  // Videos that were deleted leave the open chat and the list at once.
  function forgetVideos(ids: string[]) {
    if (shown.every((turn) => ids.includes(turn.id))) measureDock();
    list.forget(ids);
    setMadeChats((previous) => new Set([...previous].filter((id) => !ids.includes(id))));
    setConversation((previous) => {
      if (!previous || previous.owner !== accountId) return previous;
      const root = previous.root && ids.includes(previous.root) ? undefined : previous.root;
      const remaining = previous.turns.filter((turn) => !ids.includes(turn.id));
      return root === undefined && remaining.length === 0 ? undefined : { ...previous, root, turns: remaining };
    });
  }

  function answerQuestion(turn: Turn, key: QuestionKey, value: string) {
    setAnswers((previous) => setAnswer(previous, turn.key, key, { value, state: "sending" }));
  }

  // A change makes a new version of the newest finished one. The turn shows at once and goes if the server refuses it.
  // With a spec (the chat editor), `text` is the history line and the creator's own words are `spec.ask`.
  // Returns true when the server took it.
  async function sendChange(parent: Turn, text: string, spec?: ChangeSpec | ChangeSpecV2): Promise<boolean> {
    if (!account || !text || changeInFlight.current) return false;
    if (Array.from(text).length > MAX_CHANGE) {
      setFileError("Keep your change to 1,000 characters or less.");
      return false;
    }
    const owner = account.id;
    const root = chatIdOf(parent);
    turnCount.current += 1;
    const key = `turn-${turnCount.current}`;
    const turn: Turn = {
      id: PENDING_ID, key, prompt: text, style: null, files: [], title: parent.title, status: "queued", step: null, error: null,
      createdAt: new Date().toISOString(), notes: null, resultSeconds: null, originalsRemoved: false, answers: {}, questions: null, feelQuestion: null, previewAt: null, report: null,
      parent: parent.id, root, changeable: false, quality: parent.quality,
    };
    changeMadeFrom.current = parent.id;
    setTouched(true);
    setChangeFrom(undefined);
    setPrompt("");
    setActivePreset(undefined);
    setFileError("");
    setConversation((previous) => ({
      owner,
      root: previous?.owner === owner ? (previous.root ?? root) : root,
      turns: [...(previous?.owner === owner ? previous.turns : noTurns), turn],
    }));
    changeInFlight.current = true;
    try {
      const id = await changeVideo(owner, parent.id, text, spec);
      setConversation((previous) => changeTurnOf(previous, owner, key, (item) => ({ ...item, id })));
      list.refresh();
      return true;
    } catch (failure) {
      setConversation((previous) => previous?.owner === owner ? { ...previous, turns: previous.turns.filter((item) => item.key !== key) } : previous);
      setPrompt(spec ? (spec.v === 2 ? spec.notes.find((note) => note.id === "n0")?.text : spec.ask?.text) ?? "" : text);
      const message = failure instanceof Error ? failure.message : videoErrorText("");
      setFileError(message);
      // The version changed under the selection: forget it and load the timeline again. The tray stays until the base moves on.
      if (spec && message === videoErrorText("stale_selection")) {
        editor.clearSelection();
        editor.retry();
      }
      return false;
    } finally {
      changeInFlight.current = false;
    }
  }

  async function send(seconds?: number) {
    if (uploadController.current) return;
    if (editorReady && files.length === 0) {
      if (editor.finalPending) {
        setFileError("The final file is still being made. Your notes are queued: press Apply when it’s ready.");
        return;
      }
      await applyEdits();
      return;
    }
    if (base && files.length === 0) {
      await sendChange(base, prompt.trim());
      return;
    }
    // A change of this chat is being made: say so, rather than asking for a video.
    const waiting = sendWhileBusyText({ fileCount: files.length, changeRunning: changing || (inEditor && editor.busy) });
    if (waiting) {
      setFileError(waiting);
      return;
    }
    const styleProblem = maker.job?.kind === "link" ? STYLE_STARTING_TEXT : styleSendProblem(styleKnown?.state);
    if (styleProblem) {
      setFileError(styleProblem);
      return;
    }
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
    setTouched(true);
    turnCount.current += 1;
    const key = `turn-${turnCount.current}`;
    // Sent inside an open chat, the new video joins that chat and starts with its answers to the first questions.
    const chat = inChat ? openRoot : undefined;
    if (editSettings.fresh === true) setAskSettings((previous) => new Set(previous).add(key));
    const inherited = chat ? chatDefaults(shown.filter((item) => item.status !== "uploading"))?.answers ?? {} : {};
    const message = {
      prompt: prompt.trim(),
      style: style?.id ?? null,
      files: files.map(({ name, size }) => ({ name, size })),
    };
    // The turn is in the conversation from the start, as pending until the server gives it an id.
    const turn: Turn = {
      ...message, id: PENDING_ID, key, seconds,
      previewFile: files.find((file) => mediaType(file)?.startsWith("video/")),
      title: message.prompt.split("\n")[0]?.slice(0, 80) || message.files[0]?.name || "Untitled video",
      status: "uploading", step: null, error: null, createdAt: new Date().toISOString(),
      notes: null, resultSeconds: null, originalsRemoved: false, answers: inherited, questions: null, feelQuestion: null, previewAt: null, report: null,
      parent: null, root: chat ?? null, changeable: false, quality,
    };
    if (!inChat) measureDock();
    setFileError("");
    setUploadProgress(0);
    setUploadKey(key);
    setConversation((previous) => ({
      owner: account.id,
      root: previous?.owner === account.id ? previous.root : undefined,
      turns: [...(previous?.owner === account.id ? previous.turns : noTurns), turn],
    }));
    const changeTurn = (change: (item: Turn) => Turn) => setConversation((previous) => changeTurnOf(previous, account.id, key, change));
    // The id of the new video, once the server has one. Its chat starts with it when no chat is open.
    let createdId: string | undefined;
    try {
      await sendVideo({
        userId: account.id, prompt, style: style?.id, templateVersion: style?.version, quality, chat, files, signal: controller.signal,
        styleSource: style && styleSource && !styleSource.removed ? styleSource.id : undefined,
        onCreated: (id) => {
          createdId = id;
          setUploadingId(id);
          setMadeChats((previous) => new Set(previous).add(id));
          changeTurn((item) => ({ ...item, id }));
          setConversation((previous) => previous?.owner === account.id && previous.root === undefined ? { ...previous, root: id } : previous);
        },
        onProgress: setUploadProgress,
      });
      changeTurn((item) => ({ ...item, status: "queued" }));
      // The chat is open now, and its next message starts with its style (see adoptChat).
      resetDraft({ keepStyle: true });
      list.refresh();
      focusComposer();
    } catch (error) {
      // The turn goes and the draft stays. Cancelling shows nothing.
      setMadeChats((previous) => new Set([...previous].filter((id) => id !== createdId)));
      setConversation((previous) => {
        if (!previous || previous.owner !== account.id) return previous;
        const remaining = previous.turns.filter((item) => item.key !== key);
        const root = previous.root === createdId ? undefined : previous.root;
        return root === undefined && remaining.length === 0 ? undefined : { ...previous, root, turns: remaining };
      });
      if (!controller.signal.aborted) setFileError(error instanceof Error ? error.message : "Something went wrong. Try again.");
    } finally {
      uploadController.current = null;
      setUploadingId(undefined);
      setUploadKey(undefined);
      setUploadProgress(null);
    }
  }

  const close = () => setModal(null);

  function openShare(video: Video) {
    if (!accountId) return;
    const familyShare = shareList.find((share) => share.family === chatIdOf(video));
    setShareTarget({ owner: accountId, video, replacing: Boolean(familyShare && familyShare.videoId !== video.id) });
  }

  function askUnshare(family: string) {
    const share = shareList.find((item) => item.family === family);
    if (accountId && share) setUnshareTarget({ owner: accountId, share });
  }

  async function confirmShare(video: Video, consentVersion: string) {
    if (!account) throw new Error("Log in to share your video.");
    const owner = account.id;
    const family = chatIdOf(video);
    const share = await shareVideo(owner, video.id, consentVersion);
    dismissNudge(family);
    setShares((previous) => ({ owner, list: [share, ...(previous?.owner === owner ? previous.list.filter((item) => item.family !== family) : [])] }));
    return share.id;
  }

  async function confirmUnshare(owner: string, share: ExploreShare) {
    await unshareVideo(owner, share.id);
    setShares((previous) => previous?.owner === owner ? { owner, list: previous.list.filter((item) => item.id !== share.id) } : previous);
  }

  // Share controls for a finished video in the open chat.
  function exploreFor(turn: Turn) {
    if (!accountId || turn.id === PENDING_ID) return undefined;
    const family = chatIdOf(turn);
    const familyShare = shareList.find((share) => share.family === family);
    return {
      shareId: familyShare?.videoId === turn.id ? familyShare.id : null,
      familyShared: familyShare !== undefined,
      onShare: () => openShare(turn),
      onUnshare: () => askUnshare(family),
    };
  }

  function shareChat(id: string) {
    const video = chats.find((chat) => chat.id === id)?.videos.findLast((item) => item.status === "done");
    if (video) openShare(video);
  }

  function askDelete(id: string) {
    if (!accountId) return;
    setDeleteError("");
    setPendingDelete({ owner: accountId, id });
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    const { owner, id } = deleteTarget;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteVideo(owner, id);
      setPendingDelete(undefined);
      if (deleteOwner.current === owner) forgetVideos(branchOf(videos, id));
    } catch (error) {
      if (deleteOwner.current === owner) setDeleteError(error instanceof Error ? error.message : videoErrorText(""));
    } finally {
      setDeleting(false);
    }
  }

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
      setConversation(undefined);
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
        <aside id="sidebar" aria-label="Sidebar" className={`hidden shrink-0 border-r border-white/65 motion-safe:transition-[width] motion-safe:duration-300 md:block ${navCollapsed ? "w-[53px]" : "w-[289px]"}${inEditor && editorDark ? " editor-dark" : ""}`}>
          <EditorSidebar scope="sidebar" brand={brand} email={account.email} name={profile.name} avatar={profile.avatar} onNewVideo={startNewVideo} loggingOut={loggingOut} onAccountAction={(action) => void accountAction(action)} collapsed={navCollapsed} newVideoDisabled={uploading} chats={chats} videosStatus={list.status} selectedVideoId={selectedId} onSelectVideo={selectChat} onDeleteVideo={askDelete} onRetryVideos={list.refresh} onToggle={() => (inEditor ? setRailsInEditor((rails) => ({ ...rails, nav: !rails.nav })) : setSidebarCollapsed((collapsed) => !collapsed))}
            exploreActive={onExplore} teamLink={team.role !== null} teamActive={onTeam} sharedChats={sharedChats} onShareVideo={shareChat} onUnshareVideo={askUnshare} />
        </aside>
      )}
      <div className={`relative flex min-h-0 min-w-0 flex-1 flex-col${inEditor ? ` editor-ui${editorDark ? " editor-dark" : ""}` : ""}`}>
        <header id="editor-header" className={`relative z-30 flex shrink-0 items-center justify-between gap-2 pr-4 pl-[18px] md:px-5${inEditor ? " pointer-events-none h-12 max-md:hidden md:absolute md:top-0 md:right-0 md:pr-3 [&>*]:pointer-events-auto" : " h-16"}`}>
          {signedIn ? <>
            <div className="flex items-center gap-2 md:hidden">
              <button id="editor-open-sidebar" type="button" aria-label="Open sidebar" aria-haspopup="dialog" aria-expanded={modal === "sidebar"} aria-controls={modal === "sidebar" ? sidebarId : undefined} onClick={openDrawer} className="-ml-2 grid size-9 place-items-center rounded-full text-stone-500 hover:bg-stone-200">
                <PanelLeft aria-hidden="true" size={18} />
              </button>
              <span className="[&_svg]:h-[17px] [&_svg]:w-[104px]">{brand}</span>
            </div>
            {inChat && !offHome && !inEditor && shown[0] && <p id="chat-title" className="hidden min-w-0 max-w-[50%] truncate text-sm md:block">{shown[0].title}</p>}
            <div className="ml-auto flex items-center gap-1">
              {/* While editing, this header is hidden on phones and the editor's own bar has this button. */}
              {!inEditor && (
                <EditSettingsButton open={modal === "settings"} onOpen={() => setModal("settings")} size={17} className="grid size-9 place-items-center rounded-full text-stone-500 hover:bg-stone-200 md:hidden" />
              )}
            <button id="open-upgrade" type="button" onClick={() => setModal("upgrade")} className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-[13px]/4 font-normal whitespace-nowrap text-[oklch(0.681_0.162_75.834)] transition-colors hover:bg-amber-100/60">
              <Zap aria-hidden="true" size={16} className="fill-amber-400 stroke-amber-400" /> Upgrade
            </button>
            </div>
          </> : <>
            <Link id="editor-home-link" href="/" aria-label="Back to home" className="[&_svg]:w-[117px]">{brand}</Link>
            <div className="flex items-center gap-2 md:gap-3">
              <Link id="explore-link-header" href={EXPLORE_PATH} aria-label="Explore" aria-current={onExplore ? "page" : undefined}
                className={`${pillClass} gap-1.5 max-md:size-10 max-md:px-0 ${onExplore ? "bg-surface" : "hover:bg-surface"}`}>
                <Compass aria-hidden="true" size={16} className="shrink-0" /><span aria-hidden="true" className="max-md:hidden">Explore</span>
              </Link>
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
          className={inEditor ? "relative flex min-h-0 flex-1 flex-col overflow-hidden outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink max-md:pb-[calc(max(0.5rem,env(safe-area-inset-bottom))+var(--keyboard-inset,0px))]" : "relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-y-none outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink scroll-pb-[calc(var(--composer-height,113px)+1rem)] pb-[calc(var(--composer-height,113px)+var(--dock-offset)+1rem)] [scrollbar-width:none] md:pb-0 md:[scrollbar-gutter:stable_both-edges] md:[scrollbar-width:auto]"}
        >
          {exploreView ? (
            <ExploreView view={exploreView} viewer={accountId ?? null} active={active} onNeedLogin={() => setModal("signup")} />
          ) : onTeam ? (
            <TeamTemplates role={team.role} roleReady={team.ready} active={active} />
          ) : (
          <div id="editor-main" role={active ? "main" : undefined} aria-labelledby={active && !inEditor ? (inChat ? "chat-heading" : "start-title") : undefined} aria-label={active && inEditor ? "Video editor" : undefined}
            className={`relative mx-auto flex w-full ${inEditor ? "min-h-0 flex-1 px-3 pt-1 md:pt-0 md:pb-3" : `max-w-[800px] shrink-0 px-4 ${inChat ? "pt-6 pb-8 md:pt-10" : "pt-6 md:pt-[14vh]"}`} flex-col`}>
            {inEditor ? (
              <ChatEditor editor={editor} progress={editorProgress} announce={announce} onRetry={retryChange}
                next={nextLabel} percent={changePercent} failure={failedChange ? failedChange.error ?? "" : undefined}
                ask={askAI} onOpenSettings={openEditSettings} settingsOpen={modal === "settings"} newVersion={offered ? { label: offered.label, onOpen: openOffered } : undefined} onOpenVersion={openEditor} fromLabel={editor.applied ? labelOfId(editor.applied.from) : "the earlier version"}
                trayHost={trayHost} onApply={() => void applyEdits()} applying={applying} versions={editorVersions} />
            ) : inChat && accountId ? (
              <VideoConversation
                turns={shown}
                userId={accountId}
                uploadKey={uploadKey}
                uploadProgress={uploadProgress}
                questions={list.questions}
                answers={answers}
                onAnswer={answerQuestion}
                askSettings={askSettings}
                onDelete={askDelete}
                exploreFor={exploreFor}
                changeTargetId={picked?.id}
                onContinue={(id) => { setChangeFrom(id); focusComposer(); }}
                onEdit={openEditor}
              />
            ) : (
              <h1 id="start-title" className="mx-auto max-w-[19rem] text-center text-xl leading-tight font-medium tracking-[-0.03em] text-balance md:max-w-none md:text-[32px] md:leading-[1.05]">How would you like to edit your video?</h1>
            )}
          </div>
          )}
          {hydrated && <Suspense fallback={null}>
            <ChatAddress accountId={accountId} videos={list.videos} listReady={list.status === "ready"} hasTurns={turns.length > 0} earlyId={editorEarlyId} uploading={uploading} made={madeChats} steps={steps} untouched={!touched}
              screen={!openRoot ? { at: "start" } : editor.openId ? { at: "edit", id: editor.openId, chat: openRoot } : { at: "chat", id: openRoot }}
              onShow={showScreen} onStyle={applyStyleSource} onStale={list.refresh} />
          </Suspense>}
          <div ref={composerDock} id="composer-dock" className={`${offHome ? "hidden " : ""}${inEditor ? "relative z-20 mx-auto w-full shrink-0 px-3 pt-2 pb-1 md:absolute md:right-[calc(0.75rem+1px)] md:bottom-[calc(0.75rem+1px)] md:w-[calc(var(--editor-panel-w)-2px)] md:px-2 md:pt-2 md:pb-2" : `fixed right-4 bottom-(--dock-offset) left-[18px] z-20 md:right-auto md:left-auto md:mx-auto md:w-full md:max-w-[800px] md:px-4 ${inChat ? "max-md:before:absolute max-md:before:-inset-x-5 max-md:before:top-6 max-md:before:-bottom-10 max-md:before:-z-10 max-md:before:bg-canvas max-md:before:content-[''] md:shadow-[0_12px_0_var(--color-canvas)] md:sticky md:bottom-0 md:mt-auto md:pt-2 md:pb-4 md:bg-canvas md:before:absolute md:before:inset-x-0 md:before:bottom-full md:before:h-6 md:before:bg-linear-to-t md:before:from-canvas md:before:to-transparent md:before:content-['']" : "md:static md:z-auto md:pt-7"}`}`}>
            {/* The tray row sits in the dock, so it stays pinned right above the chat box. */}
            {inEditor && <div id="edit-tray-host" ref={setTrayHost} />}
            {/* While the files are sent, the draft is already in the conversation. It comes back if the upload fails. */}
            <Composer prompt={uploading ? "" : prompt} setPrompt={(value) => { setPrompt(value); setActivePreset(undefined); }} styleStatus={{ now: uploading ? undefined : styleKnown, job: maker.job, problem: maker.problem, onRetry: () => void retryStyle(), onUpload: () => styleFile.current?.click(), onChoose: () => setModal("styles") }}
              madeWith={base?.style ?? null} onNewWithStyle={() => openStart({ keepStyle: true, keepWords: true })} onUseLink={(link) => void startFromLink(link)} styleSource={uploading ? undefined : styleSource} quality={quality} onQuality={setQuality} files={uploading ? noFiles : files} fileError={fileError} input={input}
              onChooseFiles={() => picker.current?.click()} onDropFiles={addFiles}
              onRemoveStyle={() => { pickStyle(undefined); focusComposer(); }}
              onRemoveFile={(file) => setFiles((items) => items.filter((entry) => fileKey(entry) !== fileKey(file)))}
              uploadProgress={uploadProgress} onCancelUpload={() => uploadController.current?.abort()} onSend={(seconds) => void send(seconds)}
              conversation={inChat} canChange={base !== undefined} changeTarget={changeTarget}
              selection={chipLabel ? { label: chipLabel, kind: noteNumber > 0 ? undefined : editor.target?.kind, onClear: () => (noteNumber > 0 ? editor.clearNote() : editor.clearSelection()) } : undefined} inEditor={inEditor}
              busy={busy ? (changing ? "change" : "video") : null} onChooseStyle={() => setModal("styles")}
            />
          </div>
          {!inChat && !offHome && (
            <div className={signedIn ? "pt-10 md:pt-0" : "pt-[46px] md:pt-0"}>
              <Gallery activePreset={activePreset} onPreset={choosePreset} onViewAll={() => setModal("styles")} selected={style} onSelect={chooseStyle} templates={templates} />
            </div>
          )}
        </div>
        {!signedIn && tutorialOpen && !offHome && <Tutorial onOpen={() => setModal("tutorial")} onDismiss={() => { dismissTutorial(window.localStorage); setTutorialClosed(true); }} />}
      </div>
      {account && !offHome && (
        <aside id="edit-settings-sidebar" aria-label="Edit settings" className={`hidden shrink-0 overflow-hidden border-l border-white/65 bg-surface motion-safe:transition-[width] motion-safe:duration-300 md:block ${settingsShown ? "w-[280px]" : "w-[53px]"}${inEditor && editorDark ? " editor-dark" : ""}`}>
          <div className="flex h-full min-h-0 flex-col px-2 py-2">
            <div className="flex h-9 shrink-0 items-center justify-between">
              {settingsShown && <h2 className="pl-2 text-sm font-medium">Edit settings</h2>}
              <button id="toggle-edit-settings" type="button" aria-label={settingsShown ? "Hide edit settings" : "Show edit settings"} title={settingsShown ? "Hide edit settings" : "Show edit settings"} aria-expanded={settingsShown} aria-controls="edit-settings"
                onClick={() => (inEditor ? setRailsInEditor((rails) => ({ ...rails, settings: !settingsShown })) : setSettingsPref(!settingsShown))} className="grid size-9 shrink-0 place-items-center rounded-full text-stone-500 transition-colors hover:bg-stone-200">
                {settingsShown ? <PanelRight aria-hidden="true" size={16} /> : <SlidersHorizontal aria-hidden="true" size={16} />}
              </button>
            </div>
            {settingsShown && (
              <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2 pt-2 pb-2">
                <EditSettingsPanel scope="side" state={editSettings} styleLabel={style?.label ?? null} onChooseStyle={() => setModal("styles")} />
              </div>
            )}
          </div>
        </aside>
      )}
      <input id="attachment-picker" hidden ref={picker} type="file" multiple accept="video/*,audio/*,image/*" onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} />
      <input id="style-file-picker" hidden ref={styleFile} type="file" accept={OWN_ACCEPT} onChange={(event) => { takeStyleFile(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
      {modal === "styles" && <StylePicker userId={accountId} templates={templates} own={own} maker={maker} selected={styleKnown?.state === "gone" ? undefined : style}
        onStart={startStyle} onRemoved={(slug) => { if (style?.id === slug) pickStyle(undefined); }} onApply={applyStyle} onClose={close} onNeedLogin={() => setModal("signup")} />}
      {modal === "tutorial" && <Dialog id="tutorial-dialog" title="Watch the editing tutorial" wide onClose={close}><video id="editor-tutorial-video" aria-label="Video editing tutorial" className="w-full rounded-xl bg-black" controls playsInline autoPlay poster="/tutorial.webp" src={tutorialUrl} /><p className="mt-3 text-sm text-muted">2 min tutorial · <a id="editor-tutorial-direct-link" className="underline" href={tutorialUrl}>Open video directly</a></p></Dialog>}
      {deleteTarget && <Dialog id="delete-video-dialog" title="Delete video?" onClose={() => { if (!deleting) setPendingDelete(undefined); }}>
        <p className="text-sm leading-6">{deleteVersions > 0
          ? `This deletes the video, its files and the ${deleteVersions} ${deleteVersions === 1 ? "version" : "versions"} made from it. You can’t undo this.`
          : "This deletes the video and its files. You can’t undo this."}</p>
        {deleteError && <p role="alert" className="mt-3 text-sm text-red-700">{deleteError}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <button id="delete-video-cancel" type="button" disabled={deleting} className="rounded-full bg-surface px-4 py-2 text-[13px] font-medium hover:bg-line disabled:opacity-60" onClick={() => setPendingDelete(undefined)}>Cancel</button>
          <button id="delete-video-confirm" type="button" disabled={deleting} className="rounded-full bg-red-700 px-4 py-2 text-[13px] font-medium text-white hover:bg-red-800 disabled:opacity-60" onClick={() => void confirmDelete()}>Delete</button>
        </div>
      </Dialog>}
      {account && modal === "sidebar" && (
        <ModalSurface id={sidebarId} labelledBy={sidebarTitle} onClose={dismissDrawer}
          onMotionEnd={(event) => { if (drawerClosing && event.currentTarget === event.target) close(); }}
          className={`fixed inset-y-0 right-auto left-0 m-0! h-dvh max-h-none w-3/4 overflow-hidden rounded-none! p-0 shadow-xl md:hidden ${drawerClosing ? "animate-[sidebar-exit_240ms_ease-in-out_both]" : "motion-safe:animate-[sidebar-enter_300ms_ease-in-out_both]"}`}>
          <h2 id={sidebarTitle} className="sr-only">Sidebar</h2>
          <EditorSidebar scope="mobile-sidebar" brand={brand} email={account.email} name={profile.name} avatar={profile.avatar} onNewVideo={startNewVideo} loggingOut={loggingOut} onAccountAction={(action) => void accountAction(action)} drawer onToggle={dismissDrawer} onProfileOpen={close} newVideoDisabled={uploading} chats={chats} videosStatus={list.status} selectedVideoId={selectedId} onSelectVideo={selectChat} onDeleteVideo={(id) => { close(); askDelete(id); }} onRetryVideos={list.refresh}
            exploreActive={onExplore} teamLink={team.role !== null} teamActive={onTeam} onExploreOpen={close} sharedChats={sharedChats} onShareVideo={(id) => { close(); shareChat(id); }} onUnshareVideo={(id) => { close(); askUnshare(id); }} />
        </ModalSurface>
      )}
      {account && modal === "settings" && (
        <ModalSurface id="edit-settings-sheet" labelledBy="edit-settings-sheet-title" onClose={close}
          className="fixed inset-x-0 top-auto bottom-0 m-0! max-h-[85dvh] w-full rounded-b-none! rounded-t-2xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl md:hidden">
          <div className="mb-2 flex items-center justify-between gap-4">
            <h2 id="edit-settings-sheet-title" className="text-sm font-medium">Edit settings</h2>
            <button id="edit-settings-sheet-close" type="button" aria-label="Close edit settings" autoFocus onClick={close} className="-mr-2 grid size-9 place-items-center rounded-full text-stone-500 hover:bg-stone-200"><X aria-hidden="true" size={16} /></button>
          </div>
          <EditSettingsPanel scope="sheet" state={editSettings} styleLabel={style?.label ?? null} onChooseStyle={() => setModal("styles")} />
        </ModalSurface>
      )}
      {shareTarget?.owner === accountId && shareTarget && (
        <ShareDialog title={shareTarget.video.title} styleId={shareTarget.video.style} replacing={shareTarget.replacing}
          onShare={(consentVersion) => confirmShare(shareTarget.video, consentVersion)} onClose={() => setShareTarget(undefined)} />
      )}
      {unshareTarget?.owner === accountId && unshareTarget && (
        <UnshareDialog onConfirm={() => confirmUnshare(unshareTarget.owner, unshareTarget.share)} onClose={() => setUnshareTarget(undefined)} />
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
