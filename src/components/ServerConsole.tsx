import { memo, useCallback, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import type { ServerLine } from "../lib/backend";
import { testServer, useTestServer } from "../lib/server";
import { findScript, SCRIPT_LINE } from "../lib/problems";
import { Tool } from "./Panel";

const PREFIX = /^\[[\d:]+ (\w+)\]:?/;

const KEY = "console-height";
const STANDARD = 240;
const limit = (height: number) => Math.round(Math.min(innerHeight * 0.7, Math.max(140, height)));

type Open = (path: string, line: number) => void;

const Line = memo(function Line({ text, onOpen }: { text: string; onOpen: Open }) {
  const prefix = PREFIX.exec(text);
  const level = prefix?.[1];
  const place = SCRIPT_LINE.exec(text);
  const color = level === "ERROR" || level === "FATAL" || place || /^\s+at |^Caused by:/.test(text) ? "text-danger" : level === "WARN" ? "text-folder" : "";
  const start = prefix?.[0].length ?? 0;
  return (
    <div className={`min-h-[1.55em] break-words whitespace-pre-wrap ${color}`}>
      {prefix && <span className="text-white/65">{prefix[0]}</span>}
      {place ? (
        <>
          {text.slice(start, place.index)}
          <button className="underline underline-offset-2 select-text hover:text-white" title="Open in editor" onClick={() => { const path = findScript(place[2]); if (path) onOpen(path, Number(place[1])); }}>{place[0]}</button>
          {text.slice(place.index + place[0].length)}
        </>
      ) : (
        text.slice(start)
      )}
    </div>
  );
});

const Lines = memo(function Lines({ log, onOpen }: { log: ServerLine[]; onOpen: Open }) {
  return log.map((line) => <Line key={line.id} text={line.text} onOpen={onOpen} />);
});

export default function ServerConsole({ onOpen }: { onOpen: Open }) {
  const { log, state } = useTestServer();
  const [command, setCommand] = useState("");
  const history = useRef<string[]>([]);
  const at = useRef(0);
  const [height, setHeight] = useState(() => limit(Number(localStorage.getItem(KEY)) || STANDARD));
  const list = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const open = useRef(onOpen);
  open.current = onOpen;
  const openLatest = useCallback<Open>((path, line) => open.current(path, line), []);

  useLayoutEffect(() => {
    if (following.current) list.current!.scrollTop = list.current!.scrollHeight;
  }, [log, height]);

  function resize(next: number) {
    setHeight(limit(next));
    localStorage.setItem(KEY, String(limit(next)));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const line = command.trim();
    if (!line || !(await testServer.command(line))) return;
    if (history.current.at(-1) !== line) history.current.push(line);
    at.current = history.current.length;
    following.current = true;
    setCommand("");
  }

  function browse(e: KeyboardEvent) {
    const step = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    at.current = Math.max(0, Math.min(history.current.length, at.current + step));
    setCommand(history.current[at.current] ?? "");
  }

  return (
    <section className="relative mt-2.5 flex flex-none flex-col rounded-[18px] bg-panel" style={{ height }} aria-label="Server console">
      <div
        className="absolute inset-x-5 -top-2.5 h-2.5 cursor-row-resize after:absolute after:inset-x-0 after:top-1 after:h-0.5 after:rounded-full hover:after:bg-mark focus-visible:after:bg-mark"
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-label="Console height"
        aria-valuenow={height}
        onDoubleClick={() => resize(STANDARD)}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp") resize(height + 20);
          if (e.key === "ArrowDown") resize(height - 20);
        }}
        onPointerDown={(e) => {
          const handle = e.currentTarget;
          const start = e.clientY;
          handle.setPointerCapture(e.pointerId);
          handle.onpointermove = (move) => resize(height + start - move.clientY);
          handle.onlostpointercapture = () => (handle.onpointermove = null);
        }}
      />
      <div className="flex h-10 flex-none items-center pr-2.5 pl-4">
        <h2 className="flex-1 text-sm font-semibold">Console</h2>
        <Tool icon={X} label="Hide console (Ctrl+J)" onClick={() => testServer.showConsole(false)} />
      </div>
      <div
        ref={list}
        className="scroll-thin min-h-0 flex-1 px-4 font-code text-[12.5px]/[1.55] text-white/85 select-text"
        onScroll={(e) => { const el = e.currentTarget; following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 30; }}
      >
        {log.length ? <Lines log={log} onOpen={openLatest} /> : <p className="font-sans text-sm text-white/65">{state === "stopped" ? "The server is not running." : "The server is starting …"}</p>}
      </div>
      <form className="flex-none p-2.5" onSubmit={submit}>
        <input
          className="h-8 w-full rounded-lg bg-white/8 px-2.5 font-code text-[12.5px] select-text placeholder:text-white/65 disabled:opacity-50"
          type="text"
          aria-label="Command for the server"
          placeholder={state === "running" ? "Command, for example: op YourName" : "Commands work once the server is running"}
          spellCheck={false}
          autoComplete="off"
          disabled={state !== "running"}
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={browse}
        />
      </form>
    </section>
  );
}
