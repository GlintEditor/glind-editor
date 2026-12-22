import type { Addon } from "./backend";

export type Snippet = { label: string; description: string; insert: string; top: boolean };
export type Entry = { name: string; patterns: string[]; description: string; example: string; returns: string; values: string[] };

export const lists = ["events", "effects", "conditions", "expressions", "sections", "structures", "functions", "types"] as const;
export type List = (typeof lists)[number];

export type Extension = Record<List, Entry[]> & {
  path: string;
  name: string;
  version: string;
  description: string;
  addon: string | null;
  snippets: Snippet[];
  error: string | null;
};

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const texts = (value: unknown) => (Array.isArray(value) && value.every((v) => typeof v === "string") ? value.map((v: string) => v.trim()).filter(Boolean) : null);

function toEntry(value: unknown, type: boolean): Entry | null {
  if (typeof value === "string") return { name: value.trim(), patterns: [value.trim()].filter(Boolean), description: "", example: "", returns: "", values: [] };
  if (typeof value !== "object" || value === null) return null;
  const data = value as Record<string, unknown>;
  const patterns = data.patterns === undefined && type ? [text(data.name)].filter(Boolean) : texts(typeof data.patterns === "string" ? [data.patterns] : data.patterns);
  const values = texts(data.values ?? []);
  if (!patterns?.length || !values) return null;
  return { name: text(data.name) || patterns[0], patterns, description: text(data.description), example: typeof data.example === "string" ? data.example.trimEnd() : "", returns: text(data.returns), values };
}

export function parseExtension(path: string, source: string): Extension {
  const ext: Extension = {
    path,
    name: path.slice(path.search(/[^:/]*$/)).replace(/\.json$/i, ""),
    version: "",
    description: "",
    addon: null,
    events: [],
    effects: [],
    conditions: [],
    expressions: [],
    sections: [],
    structures: [],
    functions: [],
    types: [],
    snippets: [],
    error: null,
  };
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(source);
  } catch (e) {
    return { ...ext, error: `Invalid JSON: ${(e as Error).message}` };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return { ...ext, error: "The file has to start with {." };

  ext.name = text(data.name) || ext.name;
  ext.version = text(data.version);
  ext.description = text(data.description);
  ext.addon = text(data.addon) || null;

  const parsed = { ...ext, snippets: [] as Snippet[] };
  for (const key of lists) {
    const value = data[key] ?? [];
    if (!Array.isArray(value)) return { ...ext, error: `"${key}" has to be a list.` };
    const entries = value.map((v) => toEntry(v, key === "types"));
    const wrong = entries.indexOf(null);
    if (wrong >= 0) return { ...ext, error: `Entry ${wrong + 1} in "${key}" needs a text or "patterns".` };
    parsed[key] = (entries as Entry[]).filter((entry) => entry.patterns.length);
  }
  const snippets = data.snippets ?? [];
  if (!Array.isArray(snippets)) return { ...ext, error: '"snippets" has to be a list.' };
  for (const s of snippets) {
    const insert = Array.isArray(s?.insert) ? s.insert.join("\n") : s?.insert;
    if (typeof s?.label !== "string" || !s.label || typeof insert !== "string") return { ...ext, error: 'Every snippet needs "label" and "insert".' };
    parsed.snippets.push({ label: s.label, insert, description: text(s.description), top: s.top === true || (s.top === undefined && /^(command|function|options|variables|on|every|at)\b/.test(insert)) });
  }
  return parsed;
}

export const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export const isEnabled = (ext: Extension, choices: Record<string, boolean>, addons: Addon[]) =>
  !ext.error && (choices[ext.path] ?? (!ext.addon || addons.some((a) => sameName(a.name, ext.addon!))));

export function template(name: string, addon: string | null) {
  const example = addon
    ? []
    : [{ label: "mycommand", description: "New command", insert: ["command /${1:name}:", "\tpermission: ${2:server.name}", "\ttrigger:", "\t\t$0"] }];
  const data = { name, description: "", ...(addon ? { addon } : {}), events: [], effects: [], conditions: [], expressions: [], types: [], snippets: example };
  return JSON.stringify(data, null, 2) + "\n";
}
