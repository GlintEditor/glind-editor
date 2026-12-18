import { useEffect, useState } from "react";
import { ChevronRight, Undo2 } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { backend, type GitChange, type GitCommit, type GitStatus } from "../lib/backend";
import { confirm } from "../lib/confirm";
import { fileName } from "../lib/workspace";
import Collapse from "./Collapse";
import type { Diff } from "./DiffView";
import { kinds } from "./GitPanel";
import { row, rowIdle, secondary } from "./rows";

const dates = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

type Props = {
  status: GitStatus;
  busy: boolean;
  onDiff: (diff: Diff) => void;
  onRestore: (work: () => Promise<void>) => void;
};

export default function GitLog({ status, busy, onDiff, onRestore }: Props) {
  const [commits, setCommits] = useState<GitCommit[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [files, setFiles] = useState<GitChange[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    backend.git.log().then((list) => current && setCommits(list), (e) => current && setError(String(e)));
    return () => void (current = false);
  }, [status]);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setFiles([]);
    backend.git.files(open).then((list) => current && setFiles(list), (e) => current && setError(String(e)));
    return () => void (current = false);
  }, [open]);

  async function goBack(commit: GitCommit) {
    const yes = await confirm({
      title: "Restore all scripts?",
      text: `Your scripts go back to how they were at “${commit.message}” from ${dates.format(commit.time * 1000)}. The history is kept, so you can also go forward again.`,
      action: "Restore",
    });
    if (yes) onRestore(() => backend.git.restore(commit.id, null));
  }

  return (
    <div className="scroll-thin min-h-0 flex-1">
      {error && <p className="px-1.5 pb-2 text-xs text-danger" role="alert">{error}</p>}
      {commits && !commits.length && <p className="px-1.5 text-sm text-white/65">There are no commits yet.</p>}
      {commits?.map((commit) => {
        const on = open === commit.id;
        return (
          <div key={commit.id}>
            <button className={`flex w-full items-start gap-2 rounded-lg py-1.5 pr-2 pl-1.5 text-left text-sm ${rowIdle}`} aria-expanded={on} title={commit.message} onClick={() => setOpen(on ? null : commit.id)}>
              <ChevronRight size={14} className={`mt-[3px] flex-none text-white/65 transition-transform ${on ? "rotate-90" : ""}`} />
              <span className="min-w-0">
                <span className="block truncate">{commit.message}</span>
                <span className="block truncate text-xs text-white/65">{dates.format(commit.time * 1000)}, {commit.author}</span>
              </span>
            </button>
            <AnimatePresence initial={false}>
              {on && (
                <Collapse key="files">
                  <div className="pb-2 pl-5.5">
                    {files.map(({ path, kind }) => (
                      <button key={path} className={`${row} ${rowIdle} pl-1.5`} title={path} onClick={() => onDiff({ path, from: `${commit.id}^`, to: commit.id, title: commit.message, deleted: kind === "deleted" })}>
                        <span className="flex-1 truncate">{fileName(path)}</span>
                        <span className={`flex-none text-xs font-semibold ${kinds[kind].color}`} title={kinds[kind].label}>{kinds[kind].mark}</span>
                      </button>
                    ))}
                    {commit !== commits[0] && <button className={`${secondary} mt-1.5`} disabled={busy} onClick={() => goBack(commit)}><Undo2 size={15} />Go back to here</button>}
                  </div>
                </Collapse>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}
