import { useSyncExternalStore } from "react";

// The editor's optional dark look, remembered per device. A blocked localStorage still remembers it until the page is closed.
// Kept apart from the editor's own code so the page around the editor (the notes bar and the chat box) can turn dark with it.
const DARK_KEY = "airveek-editor-dark";
const listeners = new Set<() => void>();
let memory: boolean | null = null;
const read = () => {
  if (memory !== null) return memory;
  try { return localStorage.getItem(DARK_KEY) === "1"; } catch { return false; }
};
export function setEditorDark(on: boolean) {
  memory = on;
  try { localStorage.setItem(DARK_KEY, on ? "1" : "0"); } catch { /* remembered until the page closes */ }
  listeners.forEach((notify) => notify());
}
const watch = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};
export const useEditorDark = () => useSyncExternalStore(watch, read, () => false);
