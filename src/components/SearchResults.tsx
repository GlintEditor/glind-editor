import { useMemo } from "react";
import type { FileEntry } from "../lib/backend";
import ScriptIcon from "./ScriptIcon";
import { row, rowIdle } from "./rows";

const MAX_HITS = 200;

type Hit = { line: number; before: string; match: string; after: string };

function search(files: FileEntry[], query: string) {
  const q = query.toLowerCase();
  const results: { file: FileEntry; hits: Hit[] }[] = [];
  let count = 0;
  for (const file of files) {
    const { path, content } = file;
    const hits: Hit[] = [];
    for (const [i, text] of content.split("\n").entries()) {
      const at = text.toLowerCase().indexOf(q);
      if (at < 0) continue;
      if (count === MAX_HITS) break;
      count++;
      const start = at > 18 ? at - 12 : 0;
      hits.push({
        line: i + 1,
        before: (start ? "…" : "") + text.slice(start, at).trimStart(),
        match: text.slice(at, at + q.length),
        after: text.slice(at + q.length, at + q.length + 80),
      });
    }
    if (hits.length || path.toLowerCase().includes(q)) results.push({ file, hits });
  }
  return { results, full: count === MAX_HITS };
}

export default function SearchResults({ files, query, onOpen }: { files: FileEntry[]; query: string; onOpen: (path: string, line?: number) => void }) {
  const { results, full } = useMemo(() => search(files, query), [files, query]);

  if (!results.length) return <p className="px-1.5 text-sm text-white/65">Nothing found for “{query}”.</p>;
  return (
    <>
      {results.map(({ file, hits }) => (
        <div key={file.path} className="mb-1.5">
          <button className={`${row} ${rowIdle} pl-1.5 font-semibold`} title={file.path} onClick={() => onOpen(file.path)}>
            <ScriptIcon file={file} />
            <span className="flex-1 truncate">{file.path}</span>
            {hits.length > 0 && <span className="flex-none text-xs text-white/65 tabular-nums">{hits.length}</span>}
          </button>
          {hits.map((hit) => (
            <button key={hit.line} className={`${row} ${rowIdle} pl-1.5`} onClick={() => onOpen(file.path, hit.line)}>
              <span className="min-w-5 flex-none text-right text-xs text-white/65 tabular-nums">{hit.line}</span>
              <code className="flex-1 truncate font-code text-[13px] font-normal">
                {hit.before}
                <mark className="rounded-[3px] bg-mark/45 text-white">{hit.match}</mark>
                {hit.after}
              </code>
            </button>
          ))}
        </div>
      ))}
      {full && <p className="px-1.5 py-1 text-xs text-white/65">Only the first {MAX_HITS} matches. Narrow your search to see more.</p>}
    </>
  );
}
