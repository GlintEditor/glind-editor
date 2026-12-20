import { isExtension } from "./backend";
import { fileName, workspace } from "./workspace";

export type Problem = { line: number; message: string; severity: "error" | "warning" };
export type Problems = Map<string, Problem[]>;

export const SCRIPT_LINE = /Line (\d+): \((.+?\.sk)\)/i;
const RUNTIME = /The script '(.+?)' encountered an? (error|warning) while executing/i;
const LINE = /^\s*Line (\d+)\s*:/i;
const PREFIX = /^\[[\d:]+ \w+\]:? ?(?:\[Skript\] ?)?/;

export function findScript(script: string) {
  const wanted = script.replaceAll("\\", "/").replace(/(\.sk)?$/i, ".sk").toLowerCase();
  const files = workspace.get().files.filter((file) => !isExtension(file.path));
  const exact = files.find((file) => file.path.toLowerCase() === wanted);
  if (exact) return exact.path;
  const same = files.filter((file) => fileName(file.path).toLowerCase() === wanted.split("/").at(-1));
  return same.length === 1 ? same[0].path : null;
}

type Waiting = { script: string; line: number | null; message: string; severity: Problem["severity"] };

export class ProblemReader {
  #waiting: Waiting | null = null;
  #recent = new Set<Problem>();

  read(lines: string[], old: Problems): Problems {
    const problems: Problems = new Map(old);
    for (const raw of lines) {
      const text = raw.replace(PREFIX, "");
      const parsed = SCRIPT_LINE.exec(text);
      const runtime = RUNTIME.exec(text);
      if (parsed) {
        this.#waiting = { script: parsed[2], line: Number(parsed[1]), message: "", severity: "error" };
      } else if (runtime) {
        this.#waiting = { script: runtime[1], line: null, message: "", severity: runtime[2].toLowerCase() as Problem["severity"] };
      } else if (this.#waiting) {
        this.#continue(this.#waiting, text, problems);
      } else if (/Successfully (automatically )?reloaded/i.test(text)) {
        for (const [path, list] of problems) problems.set(path, list.map((p) => (this.#recent.has(p) ? { ...p, severity: "warning" } : p)));
        this.#recent.clear();
      } else if (/Encountered .* while (automatically )?reloading/i.test(text)) this.#recent.clear();
    }
    return problems;
  }

  #continue(waiting: Waiting, text: string, problems: Problems) {
    if (!text.trim()) return;
    if (waiting.line === null) {
      const line = LINE.exec(text);
      if (!line) {
        if (!waiting.message) waiting.message = text.trim();
        return;
      }
      waiting.line = Number(line[1]);
    } else {
      waiting.message = text.trim();
      if (!/^\s/.test(text)) {
        this.#waiting = null;
        return;
      }
    }
    this.#waiting = null;
    const path = findScript(waiting.script);
    if (!path) return;
    const list = problems.get(path) ?? [];
    if (list.some((p) => p.line === waiting.line && p.message === waiting.message)) return;
    const problem = { line: waiting.line, message: waiting.message, severity: waiting.severity };
    this.#recent.add(problem);
    problems.set(path, [...list, problem]);
  }
}
