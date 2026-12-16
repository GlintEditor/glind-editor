import { useMemo } from "react";
import { ChevronRight } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { updateSettings, useSettings } from "../lib/settings";
import { outline } from "../lib/skript";
import type { ScriptFile } from "../lib/workspace";
import Collapse from "./Collapse";
import { looks } from "./ScriptIcon";
import { row, rowIdle } from "./rows";

export default function Outline({ file, onOpen }: { file: ScriptFile; onOpen: (path: string, line: number) => void }) {
  const { outline: open } = useSettings();
  const items = useMemo(() => (open ? outline(file.content) : []), [open, file.content]);
  return (
    <section className="flex max-h-[45%] flex-none flex-col border-t border-white/8 pt-1" aria-label="Outline">
      <button className={`${row} ${rowIdle} pl-1.5 font-semibold`} aria-expanded={open} onClick={() => updateSettings({ outline: !open })}>
        <ChevronRight size={14} className={`flex-none text-white/65 transition-transform ${open ? "rotate-90" : ""}`} />
        Outline
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <Collapse key="items" className="flex min-h-0 flex-col">
            <div className="scroll-thin min-h-0">
              {items.map(({ kind, label, line }) => {
                const { icon: Icon, color } = looks[kind];
                return (
                  <button key={line} className={`${row} ${rowIdle} pl-7`} title={`${label} – Line ${line}`} onClick={() => onOpen(file.path, line)}>
                    <Icon size={16} strokeWidth={1.75} className={`flex-none ${color}`} />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
              {!items.length && <p className="px-7 py-1 text-xs text-white/65">There are no events, commands or functions here yet.</p>}
            </div>
          </Collapse>
        )}
      </AnimatePresence>
    </section>
  );
}
