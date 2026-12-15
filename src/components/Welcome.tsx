import { useState, type FormEvent } from "react";
import { FolderOpen, FolderPlus, GitBranch, LoaderCircle, type LucideIcon } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { workspace } from "../lib/workspace";
import Collapse from "./Collapse";

type Form = "create" | "clone";

const forms = {
  create: { label: "Project name", placeholder: "My server", run: workspace.createProject },
  clone: { label: "Git address", placeholder: "https://github.com/name/project.git", run: workspace.cloneProject },
};

export default function Welcome({ busy }: { busy: boolean }) {
  const [form, setForm] = useState<Form | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  function toggle(next: Form) {
    setForm(form === next ? null : next);
    setValue("");
    setError("");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form || !value.trim() || busy) return;
    setError("");
    try {
      await forms[form].run(value);
    } catch (message) {
      setError(String(message));
    }
  }

  const fields = form && (
    <Collapse key={form}>
      <form className="px-3 pt-1 pb-3" onSubmit={submit}>
        <div className="flex gap-2">
          <input
            key={form}
            className="h-9 min-w-0 flex-1 rounded-lg bg-white/8 px-3 text-sm select-text placeholder:text-white/65"
            type="text"
            autoFocus
            aria-label={forms[form].label}
            placeholder={forms[form].placeholder}
            spellCheck={false}
            disabled={busy}
            value={value}
            onChange={(e) => { setValue(e.target.value); setError(""); }}
            onKeyDown={(e) => e.key === "Escape" && setForm(null)}
          />
          <button className="flex h-9 flex-none items-center gap-2 rounded-lg bg-accent px-3.5 text-sm font-semibold text-ink hover:opacity-90 disabled:opacity-50" disabled={busy || !value.trim()}>
            {busy && <LoaderCircle size={16} className="animate-spin" />}
            {busy ? "One moment …" : "Choose location"}
          </button>
        </div>
        {error && <p className="pt-2 text-xs text-danger select-text" role="alert">{error}</p>}
      </form>
    </Collapse>
  );

  return (
    <div className="scroll-thin m-auto w-full max-w-120 px-6 py-12">
      <h1 className="px-3 text-xl font-semibold">No project open</h1>
      <p className="px-3 pt-1 pb-5 text-sm text-white/65">Where would you like to start?</p>
      <Choice icon={FolderPlus} color="text-command" title="Create project" text="Make a new, empty folder for your scripts" open={form === "create"} busy={busy} onClick={() => toggle("create")} />
      <AnimatePresence initial={false}>{form === "create" && fields}</AnimatePresence>
      <Choice icon={FolderOpen} color="text-folder" title="Open project" text="Choose a server or a folder with scripts" busy={busy} onClick={workspace.pick} />
      <Choice icon={GitBranch} color="text-function" title="Clone from Git" text="Get a project from GitHub or another server" open={form === "clone"} busy={busy} onClick={() => toggle("clone")} />
      <AnimatePresence initial={false}>{form === "clone" && fields}</AnimatePresence>
    </div>
  );
}

type ChoiceProps = { icon: LucideIcon; color: string; title: string; text: string; open?: boolean; busy: boolean; onClick: () => void };

function Choice({ icon: Icon, color, title, text, open, busy, onClick }: ChoiceProps) {
  return (
    <button className="flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left hover:bg-white/7 disabled:opacity-50" aria-expanded={open} disabled={busy} onClick={onClick}>
      <Icon size={24} strokeWidth={1.5} className={`flex-none ${color}`} />
      <span>
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-[13px] text-white/65">{text}</span>
      </span>
    </button>
  );
}
