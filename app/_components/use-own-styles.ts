import { useCallback, useEffect, useState } from "react";
import { anyMaking, listOwnStyles, OWN_POLL_MS, type OwnStyle } from "../_lib/own-styles";

export type OwnStylesState = {
  status: "idle" | "loading" | "error" | "ready";
  styles: OwnStyle[];
  refresh: () => void;
  // Takes a removed style out of the list at once, before the next refresh.
  forget: (id: string) => void;
};
const none: OwnStyle[] = [];

// The creator's own styles. Nothing is fetched until `enabled` (the picker is open, or an own style is on the Style tile).
// While a style is being made the list is read again every few seconds.
export function useOwnStyles(userId: string | undefined, enabled: boolean): OwnStylesState {
  const [state, setState] = useState<{ owner?: string; status: OwnStylesState["status"]; styles: OwnStyle[] }>({ status: "idle", styles: none });
  const [round, setRound] = useState(0);
  const mine = state.owner === userId;
  const styles = mine ? state.styles : none;
  const making = mine && anyMaking(styles);

  useEffect(() => {
    if (!userId || !enabled) return;
    let current = true;
    listOwnStyles(userId).then(
      (list) => { if (current) setState({ owner: userId, status: "ready", styles: list }); },
      () => { if (current) setState((previous) => (previous.owner === userId && previous.status === "ready" ? previous : { owner: userId, status: "error", styles: none })); },
    );
    return () => { current = false; };
  }, [userId, enabled, round]);

  useEffect(() => {
    if (!enabled || !making) return;
    const timer = window.setTimeout(() => setRound((value) => value + 1), OWN_POLL_MS);
    return () => window.clearTimeout(timer);
  }, [enabled, making, round]);

  const refresh = useCallback(() => setRound((value) => value + 1), []);
  const forget = useCallback((id: string) => setState((previous) => ({ ...previous, styles: previous.styles.filter((style) => style.id !== id) })), []);
  const status = !userId || !enabled ? "idle" : mine ? state.status : "loading";
  return { status, styles, refresh, forget };
}
