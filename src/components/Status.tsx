import { workspace, type ScriptFile } from "../lib/workspace";

export default function Status({ file, cursor }: { file: ScriptFile; cursor: { line: number; column: number } }) {
  const { path, problem } = file;
  return (
    <footer className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center px-8">
      <div className="notch notch-up-l notch-up-r h-7 min-w-0 gap-4 px-4 text-xs whitespace-nowrap text-white/80 tabular-nums [--notch-r:12px]" role="status">
        {problem === "conflict" ? (
          <>
            <span className="text-danger">Another program changed this file.</span>
            <Action label="Reload" onClick={() => workspace.discard(path)} />
            <Action label="Keep mine" onClick={() => workspace.save(path, true)} />
          </>
        ) : problem === "missing" ? (
          <>
            <span className="text-danger">This file was deleted.</span>
            <Action label="Close" onClick={() => workspace.discard(path)} />
            <Action label="Restore" onClick={() => workspace.save(path, true)} />
          </>
        ) : problem ? (
          <>
            <span className="truncate text-danger" title={problem}>Not saved: {problem}</span>
            <Action label="Retry" onClick={() => workspace.save(path)} />
          </>
        ) : (
          <>
            <span>Line {cursor.line}, column {cursor.column}</span>
            <span>{file.content === file.saved ? "Saved" : "Saving …"}</span>
          </>
        )}
      </div>
    </footer>
  );
}

function Action({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button className="-mx-1.5 flex-none rounded-md px-1.5 py-0.5 font-semibold text-white hover:bg-white/12" onClick={onClick}>{label}</button>
  );
}
