import { useDeferredValue, useMemo, useState, type RefObject } from "react";
import { AnimatePresence } from "motion/react";
import { FilePlus, FolderOpen, FolderPlus, FolderX, X } from "lucide-react";
import { isExtension } from "../lib/backend";
import { workspace, type useWorkspace } from "../lib/workspace";
import Collapse from "./Collapse";
import FileTree from "./FileTree";
import GitPanel from "./GitPanel";
import type { Diff } from "./DiffView";
import Outline from "./Outline";
import ReplaceBar from "./ReplaceBar";
import { useTestServer } from "../lib/server";
import NameField, { type Naming } from "./NameField";
import { Panel, Tool } from "./Panel";
import ServerPanel from "./ServerPanel";
import type { View } from "./Rail";
import SearchResults from "./SearchResults";
import { field } from "./rows";

type Props = {
  ws: ReturnType<typeof useWorkspace>;
  view: View;
  onOpen: (path: string, line?: number) => void;
  onServerSetup: () => void;
  onDiff: (diff: Diff) => void;
  naming: Naming | null;
  onNaming: (naming: Naming | null) => void;
  searchRef: RefObject<HTMLInputElement | null>;
};

export default function Sidebar({ ws, view, onOpen, onServerSetup, onDiff, naming, onNaming, searchRef }: Props) {
  const [query, setQuery] = useState("");
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState("");
  const [folder, setFolder] = useState("");
  const [problem, setProblem] = useState("");
  const { problems } = useTestServer();
  const scripts = useMemo(() => ws.files.filter((file) => !isExtension(file.path)), [ws.files]);
  const current = scripts.find((file) => file.path === ws.active && file.readable);
  const search = useDeferredValue(query.trim());

  const toggle = (folder: string) =>
    setClosed((closed) => {
      const next = new Set(closed);
      if (!next.delete(folder)) next.add(folder);
      return next;
    });

  function start(kind: Naming | null, inside = "") {
    setFolder(inside);
    onNaming(kind);
  }

  function stop() {
    setFolder("");
    onNaming(null);
  }

  async function create(name: string) {
    const path = await (naming === "folder" ? workspace.createFolder(name) : workspace.create(name));
    setClosed((closed) => new Set([...closed].filter((folder) => !path.startsWith(`${folder}/`))));
    stop();
    if (naming === "script") onOpen(path);
  }

  const error = (
    <AnimatePresence initial={false}>
      {ws.error && <Collapse key="error" className="flex-none"><p className="px-1.5 pb-2 text-xs text-danger" role="alert">{ws.error}</p></Collapse>}
    </AnimatePresence>
  );

  if (view === "git") return <GitPanel key={ws.name} ws={ws} message={message} onMessage={setMessage} onOpen={onOpen} onDiff={onDiff} />;

  if (view === "server") return <ServerPanel open={ws.name !== null} onSetup={onServerSetup} />;

  if (view === "search")
    return (
      <Panel key="search" title="Search">
        <div className="relative mb-2 flex-none">
          <input
            ref={searchRef}
            className={`${field} pr-8`}
            type="text"
            placeholder="Search all scripts"
            aria-label="Search all scripts"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          />
          {query && (
            <span className="absolute top-0.5 right-0.5">
              <Tool icon={X} label="Clear search" onClick={() => { setQuery(""); searchRef.current?.focus(); }} />
            </span>
          )}
        </div>
        <ReplaceBar files={scripts} query={search} />
        {error}
        <div className="scroll-thin min-h-0 flex-1">{search && <SearchResults files={scripts} query={search} onOpen={onOpen} />}</div>
      </Panel>
    );

  return (
    <Panel
      key="files"
      title={ws.name ?? "Scripts"}
      tools={
        <>
          <Tool icon={FilePlus} label="New script (Ctrl+N)" disabled={ws.name === null} onClick={() => start(naming === "script" ? null : "script")} />
          <Tool icon={FolderPlus} label="New folder (Ctrl+Shift+N)" disabled={ws.name === null} onClick={() => start(naming === "folder" ? null : "folder")} />
          <Tool icon={FolderOpen} label="Open project (Ctrl+O)" onClick={workspace.pick} />
          <Tool icon={FolderX} label="Close project" disabled={ws.name === null} onClick={workspace.closeProject} />
        </>
      }
    >
      <AnimatePresence initial={false}>
        {naming && ws.name !== null && <Collapse key="naming" className="flex-none"><NameField key={naming + folder} kind={naming} folder={folder} onCreate={create} onCancel={stop} /></Collapse>}
      </AnimatePresence>
      {error}
      <AnimatePresence initial={false}>
        {problem && <Collapse key="problem" className="flex-none"><p className="px-1.5 pb-2 text-xs text-danger" role="alert">{problem}</p></Collapse>}
      </AnimatePresence>
      <div className="scroll-thin min-h-0 flex-1">
        {scripts.length || ws.folders.length ? (
          <FileTree key={ws.session} files={scripts} folders={ws.folders} problems={problems} active={ws.active} closed={closed} onToggle={toggle} onOpen={onOpen} onNew={start} onError={setProblem} />
        ) : ws.ready && ws.name !== null ? (
          <p className="px-1.5 text-sm text-white/65">There are no scripts in this project yet.</p>
        ) : ws.ready && (
          <p className="px-1.5 text-sm text-white/65">Your scripts show up here once a project is open.</p>
        )}
      </div>
      {current && <Outline file={current} onOpen={onOpen} />}
    </Panel>
  );
}
