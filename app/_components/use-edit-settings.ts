import { useCallback, useEffect, useRef, useState } from "react";
import { getEditSettings, logoViewUrl, LOGO_MAX_BYTES, LOGO_TYPES, readSettingsProfile, removeLogo, resetChatFeel, setEditSettings, uploadLogo, type EditSettings, type SettingKey } from "../_lib/edit-settings";
import { videoErrorText } from "../_lib/video-rules";

type Loaded = { key: string; settings: EditSettings; hasLogo: boolean; fresh: boolean | null; feelLabel: string | null };
export type EditSettingsState = {
  status: "loading" | "ready" | "error";
  settings: EditSettings | null;
  hasLogo: boolean;
  logoPreview: string | null;
  // True when the creator has never saved a switch (the first-upload questions are asked then); null when unknown.
  fresh: boolean | null;
  error: string;
  logoBusy: boolean;
  // The label of the open chat's remembered feel, or null; resetFeel forgets it.
  feelLabel: string | null;
  feelBusy: boolean;
  resetFeel: () => Promise<void>;
  toggle: (key: SettingKey, on: boolean) => void;
  save: (partial: Partial<EditSettings>, chat?: string) => Promise<void>;
  chooseLogo: (file: File) => Promise<void>;
  dropLogo: () => Promise<void>;
  retry: () => void;
};

// The switches of the open chat (or of the next new chat when none is open). A switch saves at once and rolls back on an error.
export function useEditSettings(userId: string | undefined, chat: string | undefined): EditSettingsState {
  const key = userId ? `${userId}|${chat ?? ""}` : "";
  const [loaded, setLoaded] = useState<Loaded>();
  const [failedKey, setFailedKey] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [logoPreview, setLogoPreview] = useState<{ owner: string; url: string } | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [feelBusy, setFeelBusy] = useState(false);
  const pending = useRef(new Map<SettingKey, number>());
  const current = useRef({ key, userId, chat });
  useEffect(() => { current.current = { key, userId, chat }; }, [key, userId, chat]);
  const preview = useRef<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    Promise.all([getEditSettings(userId, chat), readSettingsProfile(userId, controller.signal).catch(() => null)]).then(
      ([{ settings, feelLabel }, profile]) => {
        if (controller.signal.aborted) return;
        setFailedKey("");
        setLoaded((previous) => ({
          key, settings, feelLabel: chat ? feelLabel : null, hasLogo: profile?.hasLogo ?? (previous?.key.startsWith(`${userId}|`) ? previous.hasLogo : false),
          fresh: profile ? profile.fresh : null,
        }));
      },
      () => { if (!controller.signal.aborted) setFailedKey(key); },
    );
    return () => controller.abort();
  }, [key, userId, chat, attempt]);

  // After a reload there is no picture in memory: ask for a link to the saved logo.
  const hasLogoNow = loaded?.hasLogo === true;
  const haveView = logoPreview !== null && logoPreview.owner === userId;
  useEffect(() => {
    if (!userId || !hasLogoNow || haveView) return;
    let stale = false;
    logoViewUrl(userId).then((url) => { if (!stale && url) setLogoPreview((previous) => previous && previous.owner === userId ? previous : { owner: userId, url }); }, () => undefined);
    return () => { stale = true; };
  }, [userId, hasLogoNow, haveView]);

  useEffect(() => () => { if (preview.current) URL.revokeObjectURL(preview.current); }, []);

  // The account's own facts (logo, fresh) outlive a chat change; the switches belong to one chat and wait for its load.
  const mine = loaded && userId && loaded.key.startsWith(`${userId}|`) ? loaded : undefined;
  const ofChat = mine && mine.key === key ? mine : undefined;
  const status = ofChat ? "ready" : failedKey === key && key !== "" ? "error" : "loading";

  const merge = useCallback((forKey: string, full: EditSettings) => {
    setLoaded((previous) => {
      if (!previous) return previous;
      const next = { ...full };
      for (const pendingKey of pending.current.keys()) next[pendingKey] = previous.settings[pendingKey];
      // A save answers with the switches only: the chat's feel stays as loaded.
      return { ...previous, key: forKey, settings: next, fresh: false, feelLabel: previous.key === forKey ? previous.feelLabel : null };
    });
  }, []);

  const save = useCallback(async (partial: Partial<EditSettings>, forChat?: string) => {
    const owner = current.current.userId;
    if (!owner) return;
    const full = await setEditSettings(owner, partial, forChat);
    const forKey = `${owner}|${forChat ?? ""}`;
    if (forKey === current.current.key) merge(forKey, full);
    else setLoaded((previous) => previous ? { ...previous, fresh: false } : previous);
  }, [merge]);

  const toggle = useCallback((setting: SettingKey, on: boolean) => {
    const owner = current.current.userId;
    if (!owner) return;
    const forKey = current.current.key;
    const forChat = current.current.chat;
    let before: boolean | undefined;
    setLoaded((previous) => {
      if (!previous) return previous;
      before = previous.settings[setting];
      return { ...previous, settings: { ...previous.settings, [setting]: on } };
    });
    setError("");
    pending.current.set(setting, (pending.current.get(setting) ?? 0) + 1);
    const settle = () => {
      const left = (pending.current.get(setting) ?? 1) - 1;
      if (left <= 0) pending.current.delete(setting);
      else pending.current.set(setting, left);
    };
    setEditSettings(owner, { [setting]: on }, forChat).then(
      (full) => { settle(); if (current.current.key === forKey) merge(forKey, full); },
      (failure) => {
        settle();
        if (current.current.key !== forKey) return;
        setLoaded((previous) => previous && before !== undefined && pending.current.get(setting) === undefined
          ? { ...previous, settings: { ...previous.settings, [setting]: before } } : previous);
        setError(failure instanceof Error ? failure.message : videoErrorText(""));
      },
    );
  }, [merge]);

  const chooseLogo = useCallback(async (file: File) => {
    const owner = current.current.userId;
    if (!owner || logoBusy) return;
    setError("");
    if (!(LOGO_TYPES as readonly string[]).includes(file.type)) { setError("Choose a PNG, JPG or WebP picture."); return; }
    if (file.size > LOGO_MAX_BYTES) { setError("Keep your logo to 5 MB or less."); return; }
    setLogoBusy(true);
    try {
      await uploadLogo(owner, file);
      if (preview.current) URL.revokeObjectURL(preview.current);
      preview.current = URL.createObjectURL(file);
      setLogoPreview({ owner, url: preview.current });
      setLoaded((previous) => previous ? { ...previous, hasLogo: true } : previous);
      await setEditSettings(owner, { logo: true }, current.current.chat).then((full) => merge(current.current.key, full));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : videoErrorText(""));
    } finally {
      setLogoBusy(false);
    }
  }, [logoBusy, merge]);

  const dropLogo = useCallback(async () => {
    const owner = current.current.userId;
    if (!owner || logoBusy) return;
    setError("");
    setLogoBusy(true);
    try {
      await removeLogo(owner);
      if (preview.current) URL.revokeObjectURL(preview.current);
      preview.current = null;
      setLogoPreview(null);
      setLoaded((previous) => previous ? { ...previous, hasLogo: false } : previous);
      await setEditSettings(owner, { logo: false }, current.current.chat).then((full) => merge(current.current.key, full));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : videoErrorText(""));
    } finally {
      setLogoBusy(false);
    }
  }, [logoBusy, merge]);

  const resetFeel = useCallback(async () => {
    const owner = current.current.userId;
    const forChat = current.current.chat;
    const forKey = current.current.key;
    if (!owner || !forChat || feelBusy) return;
    setError("");
    setFeelBusy(true);
    try {
      await resetChatFeel(owner, forChat);
      setLoaded((previous) => previous && previous.key === forKey ? { ...previous, feelLabel: null } : previous);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : videoErrorText(""));
    } finally {
      setFeelBusy(false);
    }
  }, [feelBusy]);

  const retry = useCallback(() => { setFailedKey(""); setAttempt((value) => value + 1); }, []);

  return {
    status, settings: ofChat?.settings ?? null, hasLogo: mine?.hasLogo ?? false, logoPreview: mine && logoPreview && logoPreview.owner === userId ? logoPreview.url : null,
    fresh: mine?.fresh ?? null, error, logoBusy, feelLabel: ofChat?.feelLabel ?? null, feelBusy, resetFeel, toggle, save, chooseLogo, dropLogo, retry,
  };
}
