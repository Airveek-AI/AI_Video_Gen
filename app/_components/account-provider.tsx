"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { readCreditBalance } from "../_lib/credits";
import { getEmailAuth } from "../_lib/email-auth";
import { EMPTY_PROFILE, readProfile, writeProfile, type Profile, type ProfileChange } from "../_lib/profile";

type Account = { id: string; email: string };
type ProfileRead = { id: string; profile: Profile; error: string | null };
type CreditState = { status: "loading" | "error" } | { status: "ready"; balance: number };
type CreditRead = { id: string; state: CreditState };
type AccountContextValue = {
  account: Account | null;
  ready: boolean;
  credits: CreditState;
  refreshCredits: () => void;
  profile: Profile;
  profileLoading: boolean;
  profileError: string | null;
  refresh: () => void;
  save: (change: ProfileChange) => Promise<void>;
  logout: () => Promise<void>;
};

const AccountContext = createContext<AccountContextValue | null>(null);

export function AccountProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<{ ready: boolean; account: Account | null }>({ ready: false, account: null });
  const [creditRead, setCreditRead] = useState<CreditRead | null>(null);
  const [creditVersion, setCreditVersion] = useState(0);
  const [loaded, setLoaded] = useState<ProfileRead | null>(null);
  const [loadVersion, setLoadVersion] = useState(0);
  const latest = useRef<string | null>(null);
  const generation = useRef(0);
  const authId = auth.account?.id;

  useEffect(() => {
    const client = getEmailAuth();
    if (!client) {
      const timer = window.setTimeout(() => setAuth({ ready: true, account: null }), 0);
      return () => window.clearTimeout(timer);
    }
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      const account = session?.user.email ? { id: session.user.id, email: session.user.email } : null;
      const id = account?.id ?? null;
      if (id !== latest.current) {
        latest.current = id;
        generation.current++;
        setLoaded(null);
        setCreditRead(null);
      }
      setAuth((current) => current.ready && current.account?.id === account?.id && current.account?.email === account?.email
        ? current : { ready: true, account });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!authId) return;
    const controller = new AbortController();
    const version = ++generation.current;
    const active = () => latest.current === authId && version === generation.current && !controller.signal.aborted;
    void readProfile(authId, controller.signal).then((profile) => {
      if (active()) setLoaded({ id: authId, profile, error: null });
    }).catch(() => {
      if (active()) setLoaded((current) => ({ id: authId, profile: current?.id === authId ? current.profile : EMPTY_PROFILE, error: "Couldn’t load your profile." }));
    });
    return () => controller.abort();
  }, [authId, loadVersion]);

  useEffect(() => {
    if (!authId) return;
    const controller = new AbortController();
    const active = () => latest.current === authId && !controller.signal.aborted;
    void readCreditBalance(authId, controller.signal).then((balance) => {
      if (active()) setCreditRead({ id: authId, state: { status: "ready", balance } });
    }).catch(() => {
      if (active()) setCreditRead({ id: authId, state: { status: "error" } });
    });
    return () => controller.abort();
  }, [authId, creditVersion]);

  const refreshCredits = useCallback(() => {
    setCreditRead(null);
    setCreditVersion((version) => version + 1);
  }, []);

  const refresh = useCallback(() => setLoadVersion((version) => version + 1), []);

  async function save(change: ProfileChange) {
    if (!authId || latest.current !== authId) throw new Error("Your session has ended. Sign in and try again.");
    const version = ++generation.current;
    const profile = await writeProfile(authId, change);
    if (latest.current === authId && version === generation.current) setLoaded({ id: authId, profile, error: null });
  }

  async function logout() {
    const client = getEmailAuth();
    if (!client || (await client.auth.signOut({ scope: "local" })).error) throw new Error("Couldn’t log out. Try again.");
  }

  const current = loaded && authId === loaded.id ? loaded : null;
  const credits: CreditState = creditRead && creditRead.id === authId ? creditRead.state : { status: "loading" };
  return <AccountContext.Provider value={{ ...auth, credits, refreshCredits, profile: current?.profile ?? EMPTY_PROFILE,
    profileLoading: !!authId && !current, profileError: current?.error ?? null, refresh, save, logout }}>{children}</AccountContext.Provider>;
}

export function useAccount() {
  const value = useContext(AccountContext);
  if (!value) throw new Error("AccountProvider is missing");
  return value;
}
