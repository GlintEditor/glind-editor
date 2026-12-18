import { useEffect, useRef, useState } from "react";
import * as monaco from "monaco-editor/esm/vs/editor/edcore.main";
import { X } from "lucide-react";
import { backend } from "../lib/backend";
import { confirm } from "../lib/confirm";
import { useSettings } from "../lib/settings";
import { fileName, workspace, type ScriptFile } from "../lib/workspace";
import { Tool } from "./Panel";

export type Diff = { path: string; from: string; to: string | null; title: string; deleted: boolean };

type Props = { diff: Diff; file: ScriptFile | null; onOpen: (path: string) => void; onClose: () => void };

const button = "h-8 flex-none rounded-lg bg-white/8 px-3 hover:bg-white/14";

export default function DiffView({ diff, file, onOpen, onClose }: Props) {
  const { fontSize } = useSettings();
  const container = useRef<HTMLDivElement>(null);
  const models = useRef<{ original: monaco.editor.ITextModel; modified: monaco.editor.ITextModel } | null>(null);
  const [error, setError] = useState("");
  const { path, from, to } = diff;
  const live = to === null ? (file?.content ?? "") : null;

  useEffect(() => {
    const editor = monaco.editor.createDiffEditor(container.current!, {
      theme: "skript",
      automaticLayout: true,
      readOnly: true,
      originalEditable: false,
      fontFamily: '"JetBrains Mono Variable", Consolas, monospace',
      fontSize,
      lineHeight: 1.65,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      renderOverviewRuler: false,
      stickyScroll: { enabled: false },
      useInlineViewWhenSpaceIsLimited: true,
      renderSideBySideInlineBreakpoint: 700,
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
      unicodeHighlight: { ambiguousCharacters: false },
    });
    const original = monaco.editor.createModel("", "skript");
    const modified = monaco.editor.createModel("", "skript");
    models.current = { original, modified };
    let current = true;
    Promise.all([backend.git.content(from, path), to === null ? null : backend.git.content(to, path)]).then(
      ([old, now]) => {
        if (!current) return;
        original.setValue(old ?? "");
        modified.setValue(to === null ? (live ?? "") : (now ?? ""));
        const first = editor.onDidUpdateDiff(() => {
          first.dispose();
          editor.revealFirstDiff();
        });
        editor.setModel({ original, modified });
      },
      (e) => current && setError(String(e)),
    );
    return () => {
      current = false;
      models.current = null;
      editor.dispose();
      original.dispose();
      modified.dispose();
    };
  }, [path, from, to, fontSize]);

  useEffect(() => {
    if (live !== null && models.current && models.current.modified.getValue() !== live) models.current.modified.setValue(live);
  }, [live]);

  async function restore() {
    const yes = await confirm({
      title: `Restore “${fileName(path)}”?`,
      text: `The script goes back to how it was at “${diff.title}”. Changes you haven't committed yet will be lost.`,
      action: "Restore",
      danger: true,
    });
    if (!yes) return;
    try {
      if (!(await workspace.flush())) throw "Some files could not be saved.";
      await backend.git.restore(to!, path);
      await workspace.refresh();
      onOpen(path);
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <div className="mt-12 flex min-h-0 flex-1 flex-col pb-3">
      <div className="flex h-11 flex-none items-center gap-2 px-4 text-sm">
        <p className="min-w-0 flex-1 truncate" title={path}><span className="font-semibold">{path}</span> <span className="pl-1.5 text-white/65">{diff.title}</span></p>
        {file && <button className={button} onClick={() => onOpen(path)}>Open</button>}
        {to !== null && !diff.deleted && <button className={button} onClick={restore}>Restore this version</button>}
        <Tool icon={X} label="Close comparison" onClick={onClose} />
      </div>
      {error && <p className="px-4 pb-2 text-sm text-danger" role="alert">{error}</p>}
      <div ref={container} className="code-view min-h-0 flex-1 select-text" />
    </div>
  );
}
