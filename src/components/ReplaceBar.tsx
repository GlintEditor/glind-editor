import { useMemo, useRef, useState } from "react";
import { workspace, type ScriptFile } from "../lib/workspace";
import { field, secondary } from "./rows";

const toPattern = (query: string) => new RegExp(query.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"), "gi");

export default function ReplaceBar({ files, query }: { files: ScriptFile[]; query: string }) {
  const [text, setText] = useState("");
  const [message, setMessage] = useState("");
  const undo = useRef<(() => number) | null>(null);

  const { hits, places } = useMemo(() => {
    if (!query) return { hits: 0, places: 0 };
    const counts = files.filter((file) => file.readable).map((file) => file.content.match(toPattern(query))?.length ?? 0);
    return { hits: counts.reduce((sum, n) => sum + n, 0), places: counts.filter(Boolean).length };
  }, [files, query]);

  function replace() {
    undo.current = workspace.replaceAll(toPattern(query), text);
    setMessage(`Replaced ${hits} ${hits === 1 ? "match" : "matches"}.`);
  }

  function back() {
    const skipped = undo.current?.() ?? 0;
    undo.current = null;
    setMessage(skipped ? `${skipped} ${skipped === 1 ? "file" : "files"} changed since then and ${skipped === 1 ? "stays" : "stay"} replaced.` : "");
  }

  if (!query && !message) return null;
  return (
    <div className="mb-3 flex flex-none flex-col gap-2">
      {query && (
        <>
          <input className={field} type="text" placeholder="Replace with" aria-label="Replace with" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
          <button className={secondary} disabled={!hits} onClick={replace}>{hits ? `Replace all (${hits} in ${places} ${places === 1 ? "file" : "files"})` : "Replace all"}</button>
        </>
      )}
      {message && (
        <p className="flex items-center gap-1 px-1.5 text-xs text-white/80" role="status">
          <span className="flex-1">{message}</span>
          {undo.current && <button className="rounded-md px-1.5 py-0.5 font-semibold text-white hover:bg-white/12" onClick={back}>Undo</button>}
        </p>
      )}
    </div>
  );
}
