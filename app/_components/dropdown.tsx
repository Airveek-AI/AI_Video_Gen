"use client";

import { Check, ChevronDown } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";

type DropdownItem<T> = { value: T; label: string; displayLabel?: string };
type DropdownProps<T> = {
  id: string;
  label: string;
  options: readonly DropdownItem<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  disabled?: boolean;
};

const optionHeight = 40;
const padding = 8;
const offset = 8;

export function Dropdown<T extends string | number>({ id, label, options, value, onChange, className = "", disabled }: DropdownProps<T>) {
  const listId = `${id}-options`;
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const typeAhead = useRef({ time: 0, search: "" });
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState<number | null>(null);
  const selected = options.findIndex((option) => option.value === value);
  const active = highlight ?? selected;
  const picked = options[selected];

  const place = useCallback(() => {
    const control = trigger.current;
    const list = popup.current;
    if (!control || !list) return;
    const anchor = control.getBoundingClientRect();
    const viewport = window.visualViewport;
    const viewTop = viewport?.offsetTop ?? 0;
    const viewLeft = viewport?.offsetLeft ?? 0;
    const viewBottom = viewTop + (viewport?.height ?? document.documentElement.clientHeight);
    const viewRight = viewLeft + (viewport?.width ?? document.documentElement.clientWidth);
    const dialog = control.closest("dialog")?.getBoundingClientRect();
    if (!anchor.width || anchor.bottom <= Math.max(viewTop, dialog?.top ?? viewTop) ||
        anchor.top >= Math.min(viewBottom, dialog?.bottom ?? viewBottom)) {
      if (list.matches(":popover-open")) list.hidePopover();
      return;
    }

    const below = Math.max(0, viewBottom - anchor.bottom - offset - padding);
    const above = Math.max(0, anchor.top - viewTop - offset - padding);
    const desiredHeight = options.length * optionHeight + padding;
    const up = below < desiredHeight && above > below;
    const height = Math.max(1, Math.min(desiredHeight, up ? above : below));
    const width = Math.min(anchor.width, Math.max(1, viewRight - viewLeft - padding * 2));
    const left = Math.max(viewLeft + padding, Math.min(anchor.left, viewRight - padding - width));

    list.style.width = `${width}px`;
    list.style.maxHeight = `${height}px`;
    list.style.left = `${left}px`;
    list.style.top = `${up ? anchor.top - offset - height : anchor.bottom + offset}px`;
    list.dataset.side = up ? "top" : "bottom";
  }, [options.length]);

  useEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open || active < 0) return;
    const list = popup.current;
    const row = list?.children[active];
    if (!list || !(row instanceof HTMLElement)) return;
    const start = row.offsetTop;
    const end = start + row.offsetHeight;
    if (start < list.scrollTop) list.scrollTop = start - padding / 2;
    else if (end > list.scrollTop + list.clientHeight) list.scrollTop = end - list.clientHeight + padding / 2;
  }, [open, active]);

  function close() {
    popup.current?.hidePopover();
  }

  function choose(index: number) {
    const option = options[index];
    if (!option) return;
    close();
    onChange(option.value);
    trigger.current?.focus({ preventScroll: true });
  }

  function onKey(event: KeyboardEvent<HTMLButtonElement>) {
    const showing = popup.current?.matches(":popover-open");
    switch (event.key) {
      case "Escape":
        if (!showing) return;
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      case "Tab":
        if (showing) close();
        return;
      case "Enter":
      case " ":
        if (!showing) return;
        event.preventDefault();
        choose(active);
        return;
      case "ArrowDown":
      case "ArrowUp":
      case "Home":
      case "End": {
        event.preventDefault();
        if (!showing) event.currentTarget.click();
        const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
          : !showing ? Math.max(0, selected)
          : Math.max(0, Math.min(options.length - 1, active + (event.key === "ArrowDown" ? 1 : -1)));
        setHighlight(next);
        return;
      }
      default: {
        if (event.ctrlKey || event.altKey || event.metaKey || event.key.length !== 1) return;
        const time = Date.now();
        const previous = typeAhead.current;
        const search = (time - previous.time < 600 ? previous.search : "") + event.key.toLocaleLowerCase();
        typeAhead.current = { time, search };
        const match = options.findIndex((option) => option.label.toLocaleLowerCase().startsWith(search));
        if (match >= 0) {
          event.preventDefault();
          if (!showing) event.currentTarget.click();
          setHighlight(match);
        }
      }
    }
  }

  return (
    <div className={className}>
      <button id={`${id}-trigger`} ref={trigger} type="button" role="combobox" aria-label={label} aria-haspopup="listbox"
        aria-controls={listId} aria-expanded={open} aria-activedescendant={open && active >= 0 ? `${id}-option-${active + 1}` : undefined}
        aria-describedby={picked ? `${id}-value` : undefined} popoverTarget={listId} disabled={disabled || !options.length}
        onKeyDown={onKey}
        className="flex h-8 w-full items-center justify-between gap-1.5 rounded-full bg-surface px-3 text-left text-[13px]/[1.5] text-ink outline-ink transition-colors hover:bg-stone-200 focus-visible:outline-2 focus-visible:outline-offset-0 aria-expanded:bg-stone-200 aria-expanded:outline-2 disabled:opacity-50">
        <span id={`${id}-value`} className="truncate">{picked?.displayLabel ?? picked?.label ?? "Select an option"}</span>
        <ChevronDown aria-hidden="true" size={15} className="shrink-0" />
      </button>
      <div ref={popup} id={listId} role="listbox" aria-label={label} popover="auto"
        onBeforeToggle={(event) => { if (event.newState === "open") place(); }}
        onToggle={(event) => {
          const showing = event.newState === "open";
          setOpen(showing);
          if (!showing) setHighlight(null);
        }}
        className="fixed inset-auto m-0 origin-top overflow-y-auto overscroll-contain rounded-xl bg-white p-1 text-[13px]/4 text-ink opacity-0 shadow-[0_8px_12px_#4444461a,0_2px_8px_-2px_#4444460d,0_1px_4px_-1px_#4444460d] open:opacity-100 motion-safe:transition-[opacity,display,overlay] motion-safe:duration-100 motion-safe:[transition-behavior:allow-discrete] starting:open:opacity-0">
        {options.map((option, index) => (
          <div key={option.value} id={`${id}-option-${index + 1}`} role="option" aria-selected={index === selected}
            onMouseDown={(event) => event.preventDefault()} onClick={() => choose(index)}
            className={`relative flex h-10 cursor-pointer items-center rounded-lg pr-2 pl-9 hover:bg-surface ${highlight === index ? "bg-surface" : ""}`}>
            {index === selected && <Check aria-hidden="true" size={14} strokeWidth={1.5} className="absolute left-2" />}
            <span className="truncate">{option.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
