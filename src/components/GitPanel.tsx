import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDownToLine, GitBranch, LoaderCircle, RefreshCw, Undo2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { backend, type GitChange, type GitStatus } from "../lib/backend";
import { confirm } from "../lib/confirm";
import { fileName, workspace, type useWorkspace } from "../lib/workspace";
import Collapse from "./Collapse";
import type { Diff } from "./DiffView";
import GitLog from "./GitLog";
import Highlight from "./Highlight";
import { Panel, Tool } from "./Panel";
import { field, primary, row, rowIdle, secondary } from "./rows";

const MAX_ROWS = 300;

export const kinds: Record<GitChange["kind"], { mark: string; color: string; label: string }> = {
  new: { mark: "N", color: "text-command", label: "new" },
  changed: { mark: "M", color: "text-folder", label: "changed" },
  deleted: { mark: "D", color: "text-danger", label: "deleted" },
  conflict: { mark: "!", color: "text-danger", label: "conflict" },
};

function suggest(changes: GitChange[]) {
  if (changes.length === 1) return `${fileName(changes[0].path)} ${kinds[changes[0].kind].label}`;
  return `${changes.length} files changed`;
}

type Props = {
  ws: ReturnType<typeof useWorkspace>;
  message: string;
  onMessage: (message: string) => void;
  onOpen: (path: string) => void;
  onDiff: (diff: Diff) => void;
};

export default function GitPanel({ ws, message, onMessage, onOpen, onDiff }: Props) {
  const [status, setStatus] = useState<GitStatus | null | undefined>(undefined);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState(false);
  const [behind, setBehind] = useState(false);
  const request = useRef(0);
  const { files, name } = ws;

  const refresh = useCallback(async () => {
    const id = ++request.current;
    try {
      const next = await backend.git.status();
      if (id === request.current) setStatus(next);
    } catch (e) {
      if (id === request.current) setError(String(e));
    }
  }, []);

  useEffect(() => {
    if (name === null) return;
    const timer = setTimeout(refresh, status === undefined ? 0 : 700);
    return () => clearTimeout(timer);
  }, [name, files, refresh]);

  useEffect(() => {
    if (name === null) return;
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [name, refresh]);

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (!(await workspace.flush())) throw "Some files could not be saved.";
      await work();
    } catch (e) {
      if (e === "behind") setBehind(true);
      else setError(String(e));
    }
    await refresh();
    setBusy(false);
  }

  if (name === null)
    return (
      <Panel title="Git">
        <p className="px-1.5 text-sm text-white/65">Open a project first.</p>
      </Panel>
    );

  const alert = (
    <AnimatePresence initial={false}>
      {error && <Collapse key="error" className="flex-none"><p className="px-1.5 pb-2 text-xs text-danger select-text" role="alert">{error}</p></Collapse>}
    </AnimatePresence>
  );
  const spinner = busy && <LoaderCircle size={16} className="animate-spin" />;

  if (!status)
    return (
      <Panel title="Git">
        {alert}
        {status === null && (
          <div className="px-1.5 text-sm">
            <p className="pb-3 text-white/65">Git keeps your scripts safe and lets you go back at any time.</p>
            <button className={primary} disabled={busy} onClick={() => run(backend.git.init)}>{spinner}Set up Git</button>
          </div>
        )}
      </Panel>
    );

  const { changes, remote, ahead } = status;
  const chosen = changes.filter((change) => !skipped.has(change.path));
  const waiting = remote !== null && status.commits && (!status.published || ahead > 0);
  const needsPull = behind || status.behind > 0;

  const commit = (push: boolean) =>
    run(async () => {
      await backend.git.commit(chosen.map((change) => change.path), message.trim() || suggest(chosen));
      onMessage("");
      setSkipped(new Set());
      if (push) await backend.git.push();
    });

  const pull = () =>
    run(async () => {
      await backend.git.pull();
      setBehind(false);
      await workspace.refresh();
      if (ahead > 0 || behind) await backend.git.push();
    });

  async function discard({ path, kind }: GitChange) {
    const isNew = kind === "new";
    const yes = await confirm({
      title: isNew ? `Delete “${fileName(path)}”?` : `Discard changes to “${fileName(path)}”?`,
      text: isNew ? "The file is new and not in any commit. It is moved to the recycle bin." : "The file goes back to how it was at the last commit. You can't undo this.",
      action: isNew ? "Delete" : "Discard",
      danger: true,
    });
    if (!yes) return;
    run(async () => {
      if (isNew) await workspace.remove(path, false);
      else await backend.git.restore("HEAD", path);
      await workspace.refresh();
    });
  }

  function toggle(path: string) {
    const next = new Set(skipped);
    if (!next.delete(path)) next.add(path);
    setSkipped(next);
  }

  return (
    <Panel title="Git" tools={<Tool icon={RefreshCw} label="Refresh" disabled={busy} onClick={() => { setError(""); refresh(); }} />}>
      <p className="flex flex-none items-center gap-2 px-1.5 pb-3 text-sm text-white/80">
        <GitBranch size={16} className="flex-none text-function" />
        <span className="truncate">{status.branch}</span>
      </p>
      {status.commits && (
        <div className="mb-3 grid flex-none grid-cols-2 gap-1 rounded-lg bg-white/6 p-0.5 text-sm" role="tablist">
          {[false, true].map((log) => (
            <button key={String(log)} className={`relative h-7 rounded-md ${history === log ? "" : "text-white/65 hover:text-white"}`} role="tab" aria-selected={history === log} onClick={() => setHistory(log)}>{history === log && <Highlight id="git" className="rounded-md" />}<span className="relative">{log ? "History" : "Changes"}</span></button>
          ))}
        </div>
      )}
      {alert}

      {history && status.commits ? (
        <motion.div key="log" className="flex min-h-0 flex-1 flex-col" initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }}>
          <GitLog status={status} busy={busy} onDiff={onDiff} onRestore={(work) => run(async () => { await work(); await workspace.refresh(); })} />
        </motion.div>
      ) : (<motion.div key="changes" className="flex min-h-0 flex-1 flex-col" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}>
      {!status.identity ? (
        <Identity busy={busy} onSave={(name, email) => run(() => backend.git.identity(name, email))} />
      ) : (
        <>
          {needsPull && (
            <div className="mb-3 flex-none">
              <p className="px-1.5 pb-2 text-xs text-white/80">There are newer commits on the remote.</p>
              <button className={primary} disabled={busy} onClick={pull}>{spinner || <ArrowDownToLine size={16} />}{ahead > 0 || behind ? "Pull & push" : "Pull"}</button>
            </div>
          )}
          {changes.length > 0 ? (
            <form className="flex-none" onSubmit={(e) => { e.preventDefault(); if (chosen.length) commit(remote !== null && !needsPull); }}>
              <input className={field} type="text" aria-label="Commit message" placeholder={chosen.length ? suggest(chosen) : "Nothing selected"} value={message} disabled={busy} onChange={(e) => onMessage(e.target.value)} />
              <div className="flex flex-col gap-1.5 pt-2">
                {remote !== null && !needsPull && <button className={primary} disabled={busy || !chosen.length}>{spinner}Commit & push</button>}
                <button type="button" className={remote !== null || needsPull ? secondary : primary} disabled={busy || !chosen.length} onClick={() => commit(false)}>{remote === null && spinner}{remote === null ? "Commit" : "Commit only"}</button>
              </div>
            </form>
          ) : waiting && !needsPull ? (
            <button className={`${primary} flex-none`} disabled={busy} onClick={() => run(backend.git.push)}>{spinner}{ahead > 0 ? `Push (${ahead})` : "Push"}</button>
          ) : (
            !needsPull && <p className="px-1.5 text-sm text-white/65">{remote === null ? "Everything is committed." : "Everything is committed and pushed."}</p>
          )}
        </>
      )}

      <div className="scroll-thin mt-3 min-h-0 flex-1">
        {changes.length > 0 && <h3 className="px-1.5 pb-1 text-xs font-semibold text-white/65">Changes ({chosen.length} of {changes.length})</h3>}
        <AnimatePresence initial={false}>
          {changes.slice(0, MAX_ROWS).map(({ path, kind }) => (
            <Collapse key={path}>
              <div className={`group ${row} ${rowIdle} pl-1.5`}>
                <input className="size-3.5 flex-none accent-accent" type="checkbox" aria-label={`Commit ${path}`} checked={!skipped.has(path)} onChange={() => toggle(path)} />
                <button className="min-w-0 flex-1 truncate text-left" title={path} disabled={kind === "new" && !files.some((file) => file.path === path)} onClick={() => (kind === "new" ? onOpen(path) : onDiff({ path, from: "HEAD", to: null, title: "Your changes", deleted: kind === "deleted" }))}>
                  {fileName(path)}
                  {path.includes("/") && <span className="pl-1.5 text-xs text-white/65">{path.slice(0, path.lastIndexOf("/"))}</span>}
                </button>
                {kind !== "conflict" && (kind !== "new" || files.some((file) => file.path === path)) && (
                  <button className="grid size-5 flex-none place-items-center rounded-md text-white/65 opacity-0 group-hover:opacity-100 hover:bg-white/14 hover:text-white focus-visible:opacity-100" aria-label={`Discard ${path}`} title="Discard changes" disabled={busy} onClick={() => discard({ path, kind })}><Undo2 size={14} /></button>
                )}
                <span className={`flex-none text-xs font-semibold ${kinds[kind].color}`} title={kinds[kind].label}>{kinds[kind].mark}</span>
              </div>
            </Collapse>
          ))}
        </AnimatePresence>
        {changes.length > MAX_ROWS && <p className="px-1.5 py-1 text-xs text-white/65">and {changes.length - MAX_ROWS} more</p>}
      </div>

      {status.identity && remote === null && status.commits && <Remote busy={busy} onSave={(url) => run(async () => { await backend.git.remote(url); await backend.git.push(); })} />}
      </motion.div>)}
    </Panel>
  );
}

function Identity({ busy, onSave }: { busy: boolean; onSave: (name: string, email: string) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave(name, email);
  };
  return (
    <form className="flex flex-none flex-col gap-1.5" onSubmit={submit}>
      <p className="px-1.5 pb-1 text-xs text-white/80">Git records the author in every commit. Others can see both after you push.</p>
      <input className={field} type="text" placeholder="Name" aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
      <input className={field} type="email" placeholder="Email" aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <button className={primary} disabled={busy || !name.trim() || !email.trim()}>Save</button>
    </form>
  );
}

function Remote({ busy, onSave }: { busy: boolean; onSave: (url: string) => void }) {
  const [url, setUrl] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (url.trim()) onSave(url);
  };
  return (
    <form className="flex flex-none flex-col gap-1.5 border-t border-white/8 pt-3" onSubmit={submit}>
      <p className="px-1.5 text-xs text-white/80">To push, create an empty repository, for example on GitHub, and paste its address here.</p>
      <input className={field} type="text" placeholder="https://github.com/name/project.git" aria-label="Git address" spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} />
      <button className={secondary} disabled={busy || !url.trim()}>Connect & push</button>
    </form>
  );
}
