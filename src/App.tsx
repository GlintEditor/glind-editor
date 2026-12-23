import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import Collapse from "./components/Collapse";
import ConfirmDialog from "./components/ConfirmDialog";
import DiffView, { type Diff } from "./components/DiffView";
import Editor from "./components/Editor";
import ExtensionsPage from "./components/ExtensionsPage";
import type { Naming } from "./components/NameField";
import Rail, { type Page, type View } from "./components/Rail";
import ResizeHandle, { useSidebarWidth } from "./components/ResizeHandle";
import ServerConsole from "./components/ServerConsole";
import ServerPage from "./components/ServerPage";
import SettingsPage from "./components/SettingsPage";
import Sidebar from "./components/Sidebar";
import Tabs from "./components/Tabs";
import TitleBar from "./components/TitleBar";
import Welcome from "./components/Welcome";
import { testServer, useTestServer } from "./lib/server";
import { accentText, inkOn, useSettings } from "./lib/settings";
import { updates } from "./lib/updates";
import { useExtensions } from "./lib/useExtensions";
import { appWindow, dragWindow, useMaximized } from "./lib/window";
import { useWorkspace, workspace } from "./lib/workspace";

export default function App() {
  const maximized = useMaximized();
  const ws = useWorkspace();
  const server = useTestServer();
  const settings = useSettings();
  const extensions = useExtensions(ws);
  const colors = { "--accent": settings.accent, "--ink": inkOn(settings.accent), "--mark": accentText(settings) } as CSSProperties;
  const [sidebar, setSidebar] = useState(true);
  const [width, setWidth] = useSidebarWidth();
  const [view, setView] = useState<View>("files");
  const [page, setPage] = useState<Page>("editor");
  const [diff, setDiff] = useState<Diff | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [searchRequest, setSearchRequest] = useState(0);

  const { name, error, active } = ws;
  const file = ws.files.find((f) => f.path === active) ?? null;
  const editable = page === "editor" && !!file?.readable;
  const tabs = ws.tabs.flatMap((path) => ws.files.find((f) => f.path === path) ?? []);

  useLayoutEffect(() => {
    document.documentElement.dataset.mode = settings.mode;
    document.documentElement.dataset.motion = settings.animations ? "on" : "off";
  }, [settings.mode, settings.animations]);

  useEffect(() => {
    workspace.start();
    updates.start();
    window.addEventListener("focus", workspace.refresh);
    window.addEventListener("blur", workspace.flush);
    let warned = false;
    const unlisten = appWindow?.onCloseRequested(async (e) => {
      if ((await workspace.flush()) || warned) return;
      e.preventDefault();
      warned = true;
      setPage("editor");
      workspace.showUnsaved("There are unsaved changes. Close again to discard them.");
    });
    return () => {
      window.removeEventListener("focus", workspace.refresh);
      window.removeEventListener("blur", workspace.flush);
      unlisten?.then((stop) => stop());
    };
  }, []);

  useEffect(() => {
    if (searchRequest) searchRef.current?.select();
  }, [searchRequest]);

  useEffect(() => {
    setPage((page) => (page === "server" || page === "diff" ? "editor" : page));
  }, [ws.session]);

  useEffect(() => {
    if (error) setSidebar(true);
  }, [error]);

  function open(path: string, line?: number) {
    workspace.open(path, line);
    setPage("editor");
  }

  function show(view: View) {
    setView(view);
    setSidebar(true);
    setPage("editor");
    if (view === "search") setSearchRequest((n) => n + 1);
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!e.ctrlKey || e.altKey || document.querySelector("dialog[open]")) return;
      const key = (e.shiftKey ? "shift+" : "") + e.key.toLowerCase();
      if (key === "b") setSidebar((open) => !open);
      else if (key === "j") {
        if (name !== null) testServer.showConsole(!testServer.get().console);
      } else if (key === "o") workspace.pick();
      else if (key === "s") workspace.flush();
      else if (key === "w") {
        if (active && page === "editor") workspace.close(active);
      } else if (key === "n" || key === "shift+n") {
        if (name !== null) {
          show("files");
          setNaming(key === "n" ? "script" : "folder");
        }
      } else if (key === "shift+f") show("search");
      else if (key === "shift+g") show("git");
      else return;
      e.preventDefault();
      e.stopPropagation();
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [name, active, page]);

  const content = page === "diff" && diff ? `diff ${diff.path} ${diff.from}` : page === "editor" ? `editor ${name === null} ${!!file}` : page;

  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
      <div className={`relative h-full overflow-hidden bg-frame ${maximized ? "" : "rounded-[28px]"}`} style={colors} onMouseDown={dragWindow}>
        <div className="absolute inset-2.5 flex">
          <Rail
            view={sidebar ? view : null}
            page={page}
            running={server.state === "running"}
            onView={(next) => (page === "editor" && sidebar && view === next ? setSidebar(false) : show(next))}
            onPage={(next) => setPage(page === next ? "editor" : next)}
          />
          <div className="relative z-1 flex-none overflow-clip [overflow-clip-margin:4px]" inert={!sidebar}>
            <motion.div className="relative h-full" style={{ width }} initial={false} animate={{ marginLeft: sidebar ? 0 : -width, opacity: sidebar ? 1 : 0 }}>
              <Sidebar
                ws={ws}
                view={view}
                onOpen={open}
                onServerSetup={() => setPage("server")}
                onDiff={(next) => { setDiff(next); setPage("diff"); }}
                naming={naming}
                onNaming={setNaming}
                searchRef={searchRef}
              />
              <ResizeHandle width={width} onChange={setWidth} />
            </motion.div>
          </div>

          <div className="flex min-w-0 flex-1 flex-col">
            <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[18px] bg-panel">
              <TitleBar maximized={maximized}>
                <AnimatePresence>
                  {tabs.length > 0 && <Tabs files={tabs} active={page === "editor" ? active : null} onOpen={open} onClose={workspace.close} />}
                </AnimatePresence>
              </TitleBar>
              <motion.div key={content} className="flex min-h-0 flex-1 flex-col" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
                {page === "settings" ? (
                  <SettingsPage />
                ) : page === "diff" && diff ? (
                  <DiffView key={`${diff.path} ${diff.from}`} diff={diff} file={ws.files.find((f) => f.path === diff.path) ?? null} onOpen={open} onClose={() => setPage("editor")} />
                ) : page === "server" && name !== null && server.loaded ? (
                  <ServerPage key={ws.session} onDone={() => setPage("editor")} />
                ) : page === "extensions" ? (
                  <ExtensionsPage extensions={extensions.all} community={extensions.community} enabled={extensions.enabled} addons={ws.addons} onOpen={open} />
                ) : file ? (
                  !file.readable && <p className="m-auto px-5 text-danger">This file is too large or not UTF-8, so it can't be edited here.</p>
                ) : ws.ready && name === null ? (
                  <Welcome busy={ws.picking} />
                ) : (
                  ws.ready && <p className="m-auto text-white/65">No script open</p>
                )}
              </motion.div>
              <Editor files={ws.files} file={file?.readable ? file : null} target={ws.target} problems={server.problems} extensions={extensions.enabled} suggested={extensions.suggested} locked={ws.picking} hidden={!editable} />
            </main>
            <AnimatePresence initial={false}>
              {server.console && name !== null && <Collapse key="console" className="flex-none"><ServerConsole onOpen={open} /></Collapse>}
            </AnimatePresence>
          </div>
        </div>
        <ConfirmDialog />
      </div>
    </MotionConfig>
  );
}
