import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import type { LucideIcon } from "lucide-react";

export type MenuItem = { icon: LucideIcon; label: string; hint?: string; danger?: boolean; run: () => void };

type Props = { x: number; y: number; items: MenuItem[]; onClose: () => void };

export default function Menu({ x, y, items, onClose }: Props) {
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const { offsetWidth: width, offsetHeight: height } = menu.current!;
    setPlace({ left: Math.min(x, innerWidth - width - 12), top: Math.min(y, innerHeight - height - 12) });
    const last = document.activeElement as HTMLElement | null;
    menu.current!.querySelector("button")?.focus();
    return () => {
      if (!document.activeElement || document.activeElement === document.body) last?.focus();
    };
  }, [x, y]);

  useEffect(() => {
    const close = (e: Event) => !(e.target instanceof Node && menu.current?.contains(e.target)) && onClose();
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("blur", onClose);
    window.addEventListener("wheel", close, true);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("wheel", close, true);
    };
  }, [onClose]);

  function onKeyDown(e: KeyboardEvent) {
    e.stopPropagation();
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      onClose();
    }
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const buttons = [...menu.current!.querySelectorAll("button")];
    buttons[(buttons.indexOf(document.activeElement as HTMLButtonElement) + step + buttons.length) % buttons.length].focus();
  }

  return createPortal(
    <motion.div ref={menu} initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.12 }} className="fixed z-50 origin-top-left min-w-52 rounded-xl bg-pop p-1 text-sm shadow-2xl ring-1 ring-white/10" style={place} role="menu" onKeyDown={onKeyDown} onContextMenu={(e) => e.preventDefault()}>
      {items.map(({ icon: Icon, label, hint, danger, run }) => (
        <button key={label} className={`flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left outline-none hover:bg-white/10 focus:bg-white/10 ${danger ? "text-danger" : ""}`} role="menuitem" onClick={() => { onClose(); run(); }}>
          <Icon size={16} strokeWidth={1.75} className="flex-none" />
          <span className="flex-1">{label}</span>
          {hint && <span className="text-xs text-white/65">{hint}</span>}
        </button>
      ))}
    </motion.div>,
    document.body,
  );
}
