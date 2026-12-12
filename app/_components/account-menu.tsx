import { ChevronDown, LogOut, Sparkles, Zap } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type KeyboardEvent } from "react";
import { PROFILE_PATH } from "../_lib/profile";
import { AccountAvatar } from "./account-avatar";
import { CreditsMenuBalance } from "./credits-balance";

export type AccountMenuAction = "credits" | "upgrade" | "logout";

type AccountMenuProps = {
  id: string;
  email: string;
  name: string;
  avatar: string | null;
  collapsed: boolean;
  drawer: boolean;
  loggingOut: boolean;
  onProfileOpen?: () => void;
  onAction: (action: AccountMenuAction) => void;
};

const menuRow = "flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px]/4 font-medium outline-none transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-brand-ink disabled:cursor-wait disabled:opacity-60";

export function AccountMenu({ id, email, name, avatar, collapsed, drawer, loggingOut, onProfileOpen, onAction }: AccountMenuProps) {
  const displayName = name.trim() || email;
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  function focusItem(index: number) {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])];
    if (items.length) items[(index + items.length) % items.length]?.focus({ preventScroll: true });
  }

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')];
    const current = items.indexOf(event.target as HTMLElement);
    let target: number;
    switch (event.key) {
      case "ArrowDown": target = current + 1; break;
      case "ArrowUp": target = current < 0 ? -1 : current - 1; break;
      case "Home": target = 0; break;
      case "End": target = -1; break;
      case "Tab":
        menu.current?.hidePopover();
        return;
      default: return;
    }
    event.preventDefault();
    focusItem(target);
  }

  function choose(action: AccountMenuAction) {
    menu.current?.hidePopover();
    onAction(action);
  }

  return (
    <>
      <button
        id={`${id}-trigger`} type="button" aria-label="Open account menu" aria-haspopup="menu" aria-controls={id}
        aria-expanded={open} popoverTarget={id} title={displayName} disabled={loggingOut}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          if (!menu.current?.matches(":popover-open")) event.currentTarget.click();
          focusItem(event.key === "ArrowUp" ? -1 : 0);
        }}
        className={`flex min-h-10 min-w-0 max-w-full items-center gap-2 rounded-full text-left text-[13px]/4 font-medium transition-colors hover:bg-stone-200 aria-expanded:bg-stone-200 disabled:cursor-wait md:min-h-9 ${collapsed ? "w-9 gap-0 px-2.5" : "py-1 pr-2.5 pl-3"}`}
      >
        <AccountAvatar email={email} avatar={avatar} size={16} />
        <span className={`min-w-0 overflow-hidden whitespace-nowrap motion-safe:transition-[max-width,opacity] motion-safe:duration-300 ${collapsed ? "max-w-0 opacity-0" : "max-w-52 opacity-100"}`}>
          <span className="block truncate">{displayName}</span>
        </span>
        {!collapsed && <ChevronDown aria-hidden="true" size={14} className="shrink-0 text-stone-500" />}
      </button>
      <div
        ref={menu} id={id} popover="auto" role="menu" aria-label="Account menu"
        onToggle={(event) => {
          const isOpen = event.newState === "open";
          setOpen(isOpen);
          if (isOpen && !event.currentTarget.contains(document.activeElement)) focusItem(0);
        }}
        onKeyDown={onMenuKey}
        className={`fixed inset-auto bottom-[calc(max(0.5rem,env(safe-area-inset-bottom))+2.75rem)] left-1 m-0 max-h-[calc(100dvh-4rem)] w-[274px] origin-bottom-left translate-y-1 scale-[0.98] overflow-y-auto rounded-[14px] border border-stone-200 bg-white p-2 text-ink opacity-0 shadow-[0_8px_28px_-10px_#1c191729] open:translate-y-0 open:scale-100 open:opacity-100 md:bottom-12 motion-safe:transition-[opacity,transform,translate,scale,display,overlay] motion-safe:duration-150 motion-safe:[transition-behavior:allow-discrete] starting:open:translate-y-1 starting:open:scale-[0.98] starting:open:opacity-0 ${drawer ? "max-w-[calc(75vw-0.5rem)]" : "max-w-[calc(100vw-0.5rem)]"}`}
      >
        <Link id={`${id}-profile`} href={PROFILE_PATH} scroll={false} role="menuitem" tabIndex={-1} aria-label="Profile" className={menuRow} onClick={() => {
          menu.current?.hidePopover();
          onProfileOpen?.();
        }}>
          <AccountAvatar email={email} avatar={avatar} size={16} />
          <span className="min-w-0 flex-1">
            <span className="block truncate">{displayName}</span>
            {displayName !== email && <span className="block truncate text-xs font-normal text-muted">{email}</span>}
          </span>
        </Link>
        <div role="separator" className="mx-2.5 my-1 border-t border-stone-200" />
        <button id={`${id}-credits`} type="button" role="menuitem" aria-label="Credits" tabIndex={-1} className={`group/credits-row ${menuRow}`} onClick={() => choose("credits")}>
          <span className="grid size-4 shrink-0 place-items-center rounded-full bg-brand text-brand-ink"><Sparkles aria-hidden="true" size={12} /></span>Credits<CreditsMenuBalance />
        </button>
        <button id={`${id}-upgrade`} type="button" role="menuitem" tabIndex={-1} className={menuRow} onClick={() => choose("upgrade")}>
          <Zap aria-hidden="true" size={16} className="shrink-0 text-stone-500" />Upgrade Plan
        </button>
        <div role="separator" className="mx-2.5 my-1 border-t border-stone-200" />
        <button id={`${id}-logout`} type="button" role="menuitem" tabIndex={-1} className={menuRow} onClick={() => choose("logout")} disabled={loggingOut}>
          <LogOut aria-hidden="true" size={16} className="shrink-0 text-stone-500" />Logout
        </button>
      </div>
    </>
  );
}
