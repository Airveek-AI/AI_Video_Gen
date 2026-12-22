import { useCallback, useEffect, useState } from "react";
import { anyMaking, keepLinks, listOwnStyles, OWN_POLL_MS, type OwnStyle } from "../_lib/own-styles";

export type OwnStylesState = {
  status: "idle" | "loading" | "error" | "ready";
  styles: OwnStyle[];
  // The list was read since it was last needed: a style that is not in it is really gone.
  fresh: boolean;
  refresh: () => void;
  // Puts a style this page has just started (or finished uploading) in the list at once, before the next refresh.
  add: (style: OwnStyle) => void;
  // Takes a removed style out of the list at once, before the next refresh.
  forget: (id: string) => void;
};
type State = { owner?: string; status: OwnStylesState["status"]; styles: OwnStyle[]; fresh: boolean; linksAt: number };
const none: OwnStyle[] = [];
// The links to pictures and loops work for one hour. They are kept on screen for half of that.
const LINKS_MS = 30 * 60_000;

// The creator's own styles. Nothing is fetched until `enabled` (the picker is open, or an own style is on the Style tile).
// While a style is being made the list is read again every few seconds.
export function useOwnStyles(userId: string | undefined, enabled: boolean): OwnStylesState {
  const [state, setState] = useState<State>({ status: "idle", styles: none, fresh: false, linksAt: 0 });
  const [round, setRound] = useState(0);
  const mine = state.owner === userId;
  const styles = mine ? state.styles : none;
  const making = mine && anyMaking(styles);

  useEffect(() => {
    if (!userId || !enabled) return;
    let current = true;
    listOwnStyles(userId).then(
      (list) => {
        if (!current) return;
        const now = Date.now();
        setState((previous) => {
          const keep = previous.owner === userId && now - previous.linksAt < LINKS_MS;
          return { owner: userId, status: "ready", styles: keep ? keepLinks(previous.styles, list) : list, fresh: true, linksAt: keep ? previous.linksAt : now };
        });
      },
      () => { if (current) setState((previous) => (previous.owner === userId && previous.status === "ready" ? previous : { owner: userId, status: "error", styles: none, fresh: false, linksAt: 0 })); },
    );
    return () => { current = false; };
  }, [userId, enabled, round]);

  // While nobody needs the list it is not read, so it may be out of date the next time.
  useEffect(() => {
    if (!enabled) return;
    return () => setState((previous) => ({ ...previous, fresh: false }));
  }, [userId, enabled]);

  useEffect(() => {
    if (!enabled || !making) return;
    const timer = window.setTimeout(() => setRound((value) => value + 1), OWN_POLL_MS);
    return () => window.clearTimeout(timer);
  }, [enabled, making, round]);

  const refresh = useCallback(() => setRound((value) => value + 1), []);
  const add = useCallback((style: OwnStyle) => setState((previous) => {
    const known = previous.owner === userId ? previous : { styles: none, fresh: false, linksAt: 0 };
    return { ...known, owner: userId, status: "ready", styles: [style, ...known.styles.filter((item) => item.id !== style.id)] };
  }), [userId]);
  const forget = useCallback((id: string) => setState((previous) => ({ ...previous, styles: previous.styles.filter((style) => style.id !== id) })), []);
  const status = !userId || !enabled ? "idle" : mine ? state.status : "loading";
  return { status, styles, fresh: mine && state.fresh, refresh, add, forget };
}
