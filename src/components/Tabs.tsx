import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { EXT } from "../lib/backend";
import { fileName, isDisabled, type ScriptFile } from "../lib/workspace";
import Highlight from "./Highlight";
import ScriptIcon from "./ScriptIcon";

type Props = {
  files: ScriptFile[];
  active: string | null;
  onOpen: (path: string) => void;
  onClose: (path: string) => void;
};

export default function Tabs({ files, active, onOpen, onClose }: Props) {
  const strip = useRef<HTMLDivElement>(null);

  function reveal() {
    if (active) strip.current?.querySelector(`[data-path="${CSS.escape(active)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  useEffect(reveal, [active, files.length]);

  return (
    <motion.div className="notch notch-l notch-r h-12 min-w-0 px-2" initial={{ y: -48 }} animate={{ y: 0 }} exit={{ y: -48 }}>
      <motion.div ref={strip} layoutScroll className="flex min-w-0 gap-0.5 overflow-x-auto rounded-lg [scrollbar-width:none]" role="tablist" aria-label="Open scripts" onWheel={(e) => (e.currentTarget.scrollLeft += e.deltaY)}>
        <AnimatePresence initial={false}>
          {files.map((file) => {
            const { path } = file;
            const on = path === active;
            return (
              <motion.div
                key={path}
                data-path={path}
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: "auto", opacity: 1 }}
                exit={{ width: 0, opacity: 0, pointerEvents: "none" }}
                onAnimationComplete={() => on && reveal()}
                className={`group relative flex h-8.5 flex-none items-center overflow-hidden rounded-lg ${on ? "text-white" : "text-white/65 hover:bg-white/7 hover:text-white"}`}
                onMouseDown={(e) => e.button === 1 && e.preventDefault()}
                onAuxClick={(e) => e.button === 1 && onClose(path)}
              >
                {on && <Highlight id="tab" />}
                <button className="relative flex h-full flex-none items-center gap-2 rounded-lg pr-1 pl-2.5 text-sm whitespace-nowrap" role="tab" aria-selected={on} title={path.replace(EXT, "")} onClick={() => onOpen(path)}>
                  <ScriptIcon file={file} />
                  <span className={`${isDisabled(path) ? "line-through opacity-75" : ""} ${file.problem ? "text-danger" : ""}`}>{fileName(path)}</span>
                </button>
                <button
                  className={`relative mr-1.5 grid size-5 flex-none place-items-center rounded-md group-hover:opacity-75 hover:bg-white/14 hover:opacity-100 focus-visible:opacity-100 ${on ? "opacity-75" : "opacity-0"}`}
                  aria-label={`Close ${fileName(path)}`}
                  title="Close (Ctrl+W)"
                  onClick={() => onClose(path)}
                >
                  <X size={14} />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
}
