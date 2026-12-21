import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import * as monaco from "monaco-editor/esm/vs/editor/edcore.main";
import Worker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import { isExtension } from "../lib/backend";
import { registerCompletion } from "../lib/completion";
import type { Extension } from "../lib/extensions";
import { accentText, useSettings } from "../lib/settings";
import { applyTheme, highlightExtensions, registerJson, registerSkript } from "../lib/skript";
import type { Problems } from "../lib/problems";
import { workspace, type ScriptFile, type Target } from "../lib/workspace";
import Status from "./Status";

self.MonacoEnvironment = { getWorker: () => new Worker() };

type Open = { model: monaco.editor.ITextModel; content: string; view: monaco.editor.ICodeEditorViewState | null };

type Props = {
  files: ScriptFile[];
  file: ScriptFile | null;
  target: Target | null;
  problems: Problems;
  extensions: Extension[];
  suggested: Extension[];
  locked: boolean;
  hidden: boolean;
};

export default function Editor({ files, file, target, problems, extensions, suggested, locked, hidden }: Props) {
  const settings = useSettings();
  const suggestions = useRef(suggested);
  const sources = useRef(files);
  suggestions.current = suggested;
  sources.current = files;
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor>(null);
  const opened = useRef(new Map<string, Open>());
  const shown = useRef<string | null>(null);
  const loading = useRef(false);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const path = file?.path ?? null;

  useEffect(() => {
    registerSkript(monaco);
    registerJson(monaco);
    const completion = registerCompletion(
      monaco,
      () => suggestions.current,
      () => sources.current.filter((f) => f.readable && !isExtension(f.path)).map((f) => f.content),
    );
    const e = monaco.editor.create(container.current!, {
      model: null,
      theme: "skript",
      automaticLayout: true,
      fontFamily: '"JetBrains Mono Variable", Consolas, monospace',
      lineHeight: 1.65,
      padding: { top: 6, bottom: 14 },
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      insertSpaces: false,
      tabSize: 4,
      detectIndentation: true,
      occurrencesHighlight: "off",
      stickyScroll: { enabled: false },
      fixedOverflowWidgets: true,
      suggestLineHeight: 30,
      suggestFontSize: 13,
      wordBasedSuggestions: "off",
      quickSuggestions: { other: true, strings: true, comments: false },
      autoSurround: "never",
      suggest: { showStatusBar: false, preview: false, snippetsPreventQuickSuggestions: false, localityBonus: false },
      overviewRulerLanes: 0,
      hideCursorInOverviewRuler: true,
      lineNumbersMinChars: 4,
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
      unicodeHighlight: { ambiguousCharacters: false },
    });
    e.onDidChangeCursorPosition(({ position }) => setCursor({ line: position.lineNumber, column: position.column }));
    document.fonts.load('14px "JetBrains Mono Variable"').then(() => monaco.editor.remeasureFonts());
    editor.current = e;
    const all = opened.current;
    return () => {
      editor.current = null;
      shown.current = null;
      completion.dispose();
      e.dispose();
      all.forEach(({ model }) => model.dispose());
      all.clear();
    };
  }, []);

  useEffect(() => {
    const e = editor.current!;
    const all = opened.current;
    if (shown.current === path) return;
    const last = shown.current && all.get(shown.current);
    if (last) last.view = e.saveViewState();
    shown.current = path;
    if (!file || !path) return e.setModel(null);

    let entry = all.get(path);
    if (!entry) {
      const model = monaco.editor.createModel(file.content, isExtension(path) ? "json" : "skript");
      const created: Open = { model, content: file.content, view: null };
      model.onDidChangeContent(() => {
        if (loading.current) return;
        created.content = model.getValue(undefined, true);
        workspace.edit(path, created.content);
      });
      all.set(path, created);
      entry = created;
    }
    e.setModel(entry.model);
    if (isExtension(path)) entry.model.detectIndentation(true, 2);
    else entry.model.detectIndentation(false, 4);
    if (entry.view) e.restoreViewState(entry.view);
    const position = e.getPosition();
    if (position) setCursor({ line: position.lineNumber, column: position.column });
  }, [path, file]);

  useEffect(() => {
    const e = editor.current!;
    const byPath = new Map(files.map((f) => [f.path, f]));
    for (const [path, entry] of opened.current) {
      const now = byPath.get(path);
      if (!now) {
        entry.model.dispose();
        opened.current.delete(path);
      } else if (now.content !== entry.content) {
        const view = shown.current === path ? e.saveViewState() : null;
        loading.current = true;
        entry.model.setValue(now.content);
        loading.current = false;
        entry.content = now.content;
        if (view) e.restoreViewState(view);
      }
    }
  }, [files]);

  useEffect(() => {
    for (const [path, { model }] of opened.current) {
      const markers = (problems.get(path) ?? [])
        .filter(({ line }) => line <= model.getLineCount())
        .map(({ line, message, severity }) => ({
          message,
          severity: severity === "error" ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
          startLineNumber: line,
          endLineNumber: line,
          startColumn: model.getLineFirstNonWhitespaceColumn(line) || 1,
          endColumn: model.getLineMaxColumn(line),
        }));
      monaco.editor.setModelMarkers(model, "skript", markers);
    }
  }, [problems, path]);

  useEffect(() => {
    if (!hidden && path) editor.current!.focus();
  }, [path, hidden]);

  useEffect(() => {
    if (!target || target.path !== path) return;
    const e = editor.current!;
    e.setPosition({ lineNumber: target.line, column: 1 });
    e.revealLineInCenterIfOutsideViewport(target.line);
    e.focus();
  }, [target, path]);

  const { mode, fontSize, lineNumbers, wordWrap, minimap } = settings;
  const mark = accentText(settings);

  useEffect(() => {
    editor.current!.updateOptions({
      readOnly: locked,
      fontSize,
      lineNumbers: lineNumbers ? "on" : "off",
      wordWrap: wordWrap ? "on" : "off",
      minimap: { enabled: minimap },
    });
  }, [locked, fontSize, lineNumbers, wordWrap, minimap]);

  useEffect(() => applyTheme(monaco, mark, mode), [mark, mode]);

  useEffect(() => {
    highlightExtensions(monaco, extensions);
  }, [extensions]);

  return (
    <motion.div className="absolute inset-x-0 top-12 bottom-0" hidden={hidden} initial={false} animate={{ opacity: hidden ? 0 : 1 }} transition={hidden ? { duration: 0 } : undefined}>
      <div ref={container} className="code-view absolute inset-x-0 top-0 bottom-8 select-text" />
      {file && <Status file={file} cursor={cursor} />}
    </motion.div>
  );
}
