import { Info, Sparkles } from "lucide-react";
import { useState } from "react";
import { CREDIT_EXPLANATION, formatCredits } from "../_lib/upgrade-plans";
import { useAccount } from "./account-provider";

const tooltip = "pointer-events-none absolute bottom-full z-10 mb-1 w-max max-w-[min(15rem,70vw)] whitespace-normal rounded-md bg-ink px-2.5 py-1.5 text-left text-xs/4 font-medium text-white opacity-0 shadow-md motion-safe:transition-opacity";

const balanceLabel = (balance: number) => `${formatCredits(balance)} ${balance === 1 ? "Credit" : "Credits"}`;

export function CreditsMenuBalance() {
  const { credits } = useAccount();
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs font-medium text-stone-600">
      {credits.status === "ready" ? balanceLabel(credits.balance) : credits.status === "loading" ? "Loading…" : "Unavailable"}
      <span className="group/credit-hint relative inline-grid place-items-center" aria-hidden="true">
        <Info size={14} className="text-stone-500" />
        <span className={`${tooltip} right-0 group-hover/credit-hint:opacity-100 group-focus-visible/credits-row:opacity-100`}>{CREDIT_EXPLANATION}</span>
      </span>
    </span>
  );
}

export function CreditsBalance() {
  const { credits, refreshCredits } = useAccount();
  const id = "credits-tooltip";
  const [open, setOpen] = useState(false);
  return (
    <div id="credits-balance" className="flex min-h-16 items-center gap-2 rounded-xl bg-surface px-4">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand text-brand-ink"><Sparkles size={16} aria-hidden="true" /></span>
      <span role="status" className="text-base font-semibold">
        {credits.status === "ready" ? balanceLabel(credits.balance) : credits.status === "loading" ? "Loading balance…" : "Balance unavailable"}
      </span>
      {credits.status === "error" && <button id="retry-credits" type="button" onClick={refreshCredits} className="rounded-md px-2 py-1.5 text-xs underline hover:bg-stone-200">Retry</button>}
      <span className="group/credit-hint relative ml-0.5 inline-grid">
        <button id="credits-info" type="button" aria-label="About credits" aria-describedby={id} className="grid size-7 place-items-center rounded-full text-stone-500 hover:bg-stone-200"
          onClick={() => setOpen((previous) => !previous)} onBlur={() => setOpen(false)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && (open || event.currentTarget.matches(":focus-visible"))) {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
              event.currentTarget.blur();
            }
          }}>
          <Info aria-hidden="true" size={16} />
        </button>
        <span id={id} role="tooltip" className={`${tooltip} left-1/2 -translate-x-1/2 group-hover/credit-hint:opacity-100 group-focus-within/credit-hint:opacity-100 ${open ? "opacity-100!" : ""}`}>{CREDIT_EXPLANATION}</span>
      </span>
    </div>
  );
}
