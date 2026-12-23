import { Download, Folder, GitBranch, LoaderCircle, Puzzle, RefreshCw, Search, Server, Settings, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { hasNewCompletion, updates, useUpdates } from "../lib/updates";
import Highlight from "./Highlight";

export type View = "files" | "search" | "git" | "server";
export type Page = "editor" | "extensions" | "settings" | "server" | "diff";

type Props = {
  view: View | null;
  page: Page;
  running: boolean;
  onView: (view: View) => void;
  onPage: (page: Page) => void;
};

export default function Rail({ view, page, running, onView, onPage }: Props) {
  const state = useUpdates();
  const inEditor = page === "editor" || page === "diff";
  return (
    <nav className="flex w-12.5 flex-none flex-col gap-1 py-1 pr-2.5" aria-label="Sections">
      <Item icon={Folder} label="Scripts" title="Scripts (Ctrl+B hides them)"
            on={inEditor && view === "files"}
            onClick={() => onView("files")}
      />
      <Item icon={Search} label="Search" title="Search (Ctrl+Shift+F)"
            on={inEditor && view === "search"}
            onClick={() => onView("search")}
      />

      <Item icon={GitBranch} label="Git" title="Git (Ctrl+Shift+G)"
            on={inEditor && view === "git"}
            onClick={() => onView("git")}
      />

      <Item icon={Server} label="Test server" title="Test server"
            on={(inEditor || page === "server") && view === "server"}
            dot={running}
            onClick={() => onView("server")}
      />

      <div className="flex-1" />

      <AnimatePresence>
        {state.release && <News key="release" icon={Download} busy={state.installing !== null} label={state.installing === null ? `Install version ${state.release.version}` : `Downloading update (${state.installing} %)`} onClick={updates.install} />}
        {(hasNewCompletion(state) || state.loading) && <News key="completion" icon={RefreshCw} busy={state.loading} label={state.loading ? "Loading completions" : "Load new completions"} onClick={updates.load} />}
      </AnimatePresence>

      <Item icon={Puzzle} label="Extensions"
            on={page === "extensions"} onClick={() => onPage("extensions")}
      />
      <Item icon={Settings} label="Settings"
            on={page === "settings"} onClick={() => onPage("settings")}
      />
    </nav>
  );
}

function Item({ icon: Icon, label, title = label, on, dot = false, onClick }: { icon: LucideIcon; label: string; title?: string; on: boolean; dot?: boolean; onClick: () => void }) {
  return (
    <motion.button whileTap={{ scale: 0.9 }} className={`relative grid size-10 flex-none place-items-center rounded-lg ${on ? "text-mark" : "text-white/65 hover:bg-white/7 hover:text-white"}`} aria-label={label} aria-pressed={on} title={title} onClick={onClick}>
      {on && <Highlight id="rail" />}
      <Icon size={23} strokeWidth={1.5} className="relative" />
      <AnimatePresence>
        {dot && <motion.span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-command ring-2 ring-frame" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} />}
      </AnimatePresence>
    </motion.button>
  );
}

function News({ icon, label, busy, onClick }: { icon: LucideIcon; label: string; busy: boolean; onClick: () => void }) {
  const Icon = busy ? LoaderCircle : icon;
  return (
    <motion.button initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} whileTap={{ scale: 0.9 }} className="relative grid size-10 flex-none place-items-center rounded-lg bg-accent text-ink hover:opacity-90" aria-label={label} title={label} disabled={busy} onClick={onClick}>
      <Icon size={21} strokeWidth={1.75} className={busy ? "animate-spin" : ""} />
    </motion.button>
  );
}
