import { Check, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export type MenuItem = {
  id: string; label: string; icon?: LucideIcon; hint?: string; checked?: boolean;
  onSelect: () => void; danger?: boolean; disabled?: boolean;
};
type MenuProps = {
  id: string; label: string; title?: string; align?: "start" | "end"; trigger: ReactNode; triggerClass: string; items: MenuItem[]; disabled?: boolean;
  // The id of the button; `${id}-trigger` when not given.
  triggerId?: string;
};

const width = 220;
const gap = 8;
const rowHeight = 40;
const hintRowHeight = 52;
const titleHeight = 28;
const frame = 14;

export function Menu({ id, label, title, align = "start", trigger, triggerClass, items, disabled, triggerId }: MenuProps) {
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const menuId = `${id}-menu`;

  const place = useCallback(() => {
    const control = button.current;
    const list = menu.current;
    if (!control || !list) return;
    const anchor = control.getBoundingClientRect();
    const viewport = window.visualViewport;
    const viewTop = viewport?.offsetTop ?? 0;
    const viewLeft = viewport?.offsetLeft ?? 0;
    const viewBottom = viewTop + (viewport?.height ?? window.innerHeight);
    const viewRight = viewLeft + (viewport?.width ?? window.innerWidth);
    const below = viewBottom - gap - (anchor.bottom + gap);
    const above = anchor.top - gap - (viewTop + gap);
    const rows = items.reduce((sum, item) => sum + (item.hint ? hintRowHeight : rowHeight), 0);
    const desired = rows + (title ? titleHeight : 0) + frame;
    const up = below < desired && above > below;
    const height = Math.max(1, Math.min(desired, up ? above : below));
    const start = align === "end" ? anchor.right - width : anchor.left;
    const left = Math.max(viewLeft + gap, Math.min(start, viewRight - gap - width));
    const top = up ? anchor.top - gap - height : anchor.bottom + gap;

    list.style.width = `${width}px`;
    list.style.maxHeight = `${height}px`;
    list.style.left = `${left}px`;
    list.style.top = `${Math.max(viewTop + gap, Math.min(top, viewBottom - gap - height))}px`;
  }, [items, title, align]);

  useEffect(() => {
    if (!open) return;
    const dismiss = () => menu.current?.hidePopover();
    const dismissOnScroll = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) dismiss();
    };
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", dismissOnScroll, true);
    return () => {
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", dismissOnScroll, true);
    };
  }, [open]);

  function enabledItems() {
    return [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled), [role="menuitemradio"]:not(:disabled)') ?? [])];
  }

  function focusItem(index: number) {
    const rows = enabledItems();
    if (rows.length) rows[(index + rows.length) % rows.length]?.focus({ preventScroll: true });
  }

  function choose(item: MenuItem) {
    menu.current?.hidePopover();
    button.current?.focus({ preventScroll: true });
    item.onSelect();
  }

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const rows = enabledItems();
    const current = rows.indexOf(event.target as HTMLElement);
    let target: number;
    switch (event.key) {
      case "ArrowDown": target = current + 1; break;
      case "ArrowUp": target = current < 0 ? -1 : current - 1; break;
      case "Home": target = 0; break;
      case "End": target = -1; break;
      case "Escape":
        event.preventDefault();
        menu.current?.hidePopover();
        button.current?.focus({ preventScroll: true });
        return;
      case "Tab":
        menu.current?.hidePopover();
        return;
      default: return;
    }
    event.preventDefault();
    focusItem(target);
  }

  return (
    <>
      <button
        ref={button} id={triggerId ?? `${id}-trigger`} type="button" aria-label={label} title={label} aria-haspopup="menu" aria-controls={menuId}
        aria-expanded={open} popoverTarget={menuId} disabled={disabled}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          if (!menu.current?.matches(":popover-open")) event.currentTarget.click();
          focusItem(event.key === "ArrowUp" ? -1 : 0);
        }}
        className={triggerClass}
      >
        {trigger}
      </button>
      <div
        ref={menu} id={menuId} popover="auto" role="menu" aria-label={label}
        onBeforeToggle={(event) => { if (event.newState === "open") place(); }}
        onToggle={(event) => {
          const showing = event.newState === "open";
          setOpen(showing);
          if (!showing || menu.current?.contains(document.activeElement)) return;
          // The checked item gets the focus when there is one.
          const rows = enabledItems();
          focusItem(Math.max(0, rows.findIndex((row) => row.getAttribute("aria-checked") === "true")));
        }}
        onKeyDown={onMenuKey}
        className="fixed inset-auto m-0 overflow-y-auto overscroll-contain rounded-2xl border border-line bg-white p-1.5 text-ink opacity-0 shadow-[0_8px_24px_-8px_#1c191733] open:opacity-100 motion-safe:transition-[opacity,display,overlay] motion-safe:duration-100 motion-safe:[transition-behavior:allow-discrete] starting:open:opacity-0"
      >
        {title && <div aria-hidden="true" className="flex h-7 items-center px-2.5 text-xs text-muted">{title}</div>}
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id} id={item.id} type="button" role={item.checked === undefined ? "menuitem" : "menuitemradio"}
              aria-checked={item.checked} tabIndex={-1} disabled={item.disabled}
              onClick={() => choose(item)}
              className={`flex ${item.hint ? "h-[52px]" : "h-10"} w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] font-medium outline-none disabled:opacity-50 ${item.danger ? "text-red-700 hover:bg-red-50 focus-visible:bg-red-50" : "hover:bg-surface focus-visible:bg-surface"}`}
            >
              {Icon && <Icon aria-hidden="true" size={16} className="shrink-0" />}
              <span className="flex min-w-0 flex-col">
                {item.label}
                {item.hint && <span className="text-xs font-normal text-muted">{item.hint}</span>}
              </span>
              {item.checked && <Check aria-hidden="true" size={16} className="ml-auto shrink-0" />}
            </button>
          );
        })}
      </div>
    </>
  );
}
