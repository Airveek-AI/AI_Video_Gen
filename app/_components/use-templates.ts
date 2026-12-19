import { useCallback, useEffect, useState } from "react";
import { loadTemplates, type TemplateList } from "../_lib/templates";

export type TemplatesState = { status: "loading" | "error" | "ready"; list: TemplateList; retry: () => void };
const none: TemplateList = { templates: [], categories: [], niches: [] };

// Loads the published templates once. A failure leaves the built-in styles working and offers a retry.
export function useTemplates(): TemplatesState {
  const [state, setState] = useState<{ status: "loading" | "error" | "ready"; list: TemplateList }>({ status: "loading", list: none });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    loadTemplates().then(
      (list) => { if (current) setState({ status: "ready", list }); },
      () => { if (current) setState({ status: "error", list: none }); },
    );
    return () => { current = false; };
  }, [attempt]);
  const retry = useCallback(() => { setState({ status: "loading", list: none }); setAttempt((value) => value + 1); }, []);
  return { ...state, retry };
}
