import type { Entry, Extension, List } from "./extensions";
import { expand, show, slotTypes, typeKey, type Part } from "./pattern";

export type Kind = "event" | "effect" | "condition" | "expression" | "section" | "function" | "value" | "variable" | "option" | "property" | "snippet";

export type Suggestion = {
  label: string;
  insert: string;
  start: number;
  kind: Kind;
  rank: number;
  source: string;
  title: string;
  description: string;
  example: string;
};

type Item = { kind: Kind; parts: Part[]; lower: string[]; words: string[]; cost: number; entry: Entry; source: string; returns: string };
type Values = { value: string; type: string; source: string };

export type Index = { items: Record<"event" | "effect" | "condition" | "expression" | "section" | "structure", Item[]>; functions: Entry[]; values: Map<string, Values[]>; events: { match: RegExp; values: string[] }[]; snippets: { label: string; insert: string; description: string; top: boolean; source: string }[]; effectWords: Set<string> };

const MAX = 250;
const COMMON = "Common";
const SAME: Record<string, string[]> = {
  entity: ["player", "livingentity", "projectile", "victim"],
  livingentity: ["player"],
  offlineplayer: ["player"],
  commandsender: ["player"],
  audience: ["player", "commandsender"],
  itemtype: ["item", "itemstack", "slot"],
  item: ["itemtype", "slot"],
  direction: ["location"],
  textcomponent: ["text"],
};

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const escapeSnippet = (text: string) => text.replace(/[\\$}]/g, "\\$&");

export function buildIndex(extensions: Extension[]): Index {
  const index: Index = { items: { event: [], effect: [], condition: [], expression: [], section: [], structure: [] }, functions: [], values: new Map(), events: [], snippets: [], effectWords: new Set() };
  const seen = new Set<string>();
  const add = (extension: Extension, list: List, kind: keyof Index["items"]) => {
    for (const entry of extension[list])
      for (const pattern of entry.patterns)
        for (const { parts, cost } of expand(kind === "event" ? pattern.replace(/:$/, "") : pattern)) {
          const key = `${kind} ${show(parts)}`.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          const lower = parts.map((part) => (typeof part === "string" ? part.toLowerCase() : ""));
          const words = lower.flatMap((part) => part.split(/[^\wäöüß-]+/)).filter(Boolean);
          index.items[kind].push({ kind: kind === "structure" ? "section" : kind, parts, lower, words, cost, entry, source: extension.name, returns: entry.returns ? typeKey(entry.returns) : "" });
        }
  };
  for (const extension of extensions) {
    add(extension, "events", "event");
    add(extension, "effects", "effect");
    add(extension, "conditions", "condition");
    add(extension, "expressions", "expression");
    add(extension, "sections", "section");
    add(extension, "structures", "structure");
    index.functions.push(...extension.functions);
    for (const type of extension.types) {
      const key = typeKey(type.name);
      const known = index.values.get(key) ?? [];
      index.values.set(key, [...known, ...type.values.map((value) => ({ value, type: type.name, source: extension.name }))]);
    }
    for (const snippet of extension.snippets) index.snippets.push({ ...snippet, source: extension.name });
  }
  for (const { parts, entry } of index.items.event)
    if (entry.values.length) index.events.push({ match: new RegExp(`^${parts.map((part) => (typeof part === "string" ? escapeRegex(part) : ".+?")).join("")}(?: with priority \\w+)?$`, "i"), values: entry.values });
  for (const { lower } of index.items.effect) if (lower[0]) index.effectWords.add(lower[0].split(" ")[0]);
  return index;
}

function snippetOf(parts: Part[]) {
  let n = 0;
  return parts
    .map((part) => {
      if (typeof part === "string") return escapeSnippet(part);
      const [first] = part.slot.split("/");
      return slotTypes(part.slot).every((type) => type === "text") ? `"\${${++n}:text}"` : `\${${++n}:${escapeSnippet(first)}}`;
    })
    .join("");
}

export type Place = { mode: "code" | "string" | "comment" | "variable" | "option"; start: number };

export function placeOf(line: string): Place {
  const stack: Place[] = [{ mode: "code", start: 0 }];
  for (let i = 0; i < line.length; i++) {
    const now = stack.at(-1)!;
    const c = line[i];
    if (now.mode === "string") {
      if (c === '"' && line[i + 1] === '"') i++;
      else if (c === '"') stack.pop();
      else if (c === "%" && line[i + 1] === "%") i++;
      else if (c === "%") stack.push({ mode: "code", start: i + 1 });
      else if (c === "{" && line[i + 1] === "@") stack.push({ mode: "option", start: ++i + 1 });
    } else if (now.mode === "variable" || now.mode === "option") {
      if (c === "}") stack.pop();
      else if (now.mode === "variable" && c === "%") stack.push({ mode: "code", start: i + 1 });
    } else if (c === "%" && stack.length > 1) stack.pop();
    else if (c === '"' && stack.at(-2)?.mode === "string" && !line.slice(i).includes("%")) stack.splice(-2);
    else if (c === '"') stack.push({ mode: "string", start: i + 1 });
    else if (c === "{") stack.push(line[i + 1] === "@" ? { mode: "option", start: ++i + 1 } : { mode: "variable", start: i + 1 });
    else if (c === "#" && !/[&§<]/.test(line[i - 1] ?? "")) {
      if (line[i + 1] === "#") i++;
      else return { mode: "comment", start: i };
    }
  }
  return stack.at(-1)!;
}

const masked = (text: string) => text.replace(/"(?:[^"]|"")*"/g, (s) => `"${"\0".repeat(s.length - 2)}"`).replace(/\{[^{}]*\}/g, (s) => `{${"\0".repeat(s.length - 2)}}`);
const isWord = (c: string | undefined) => c !== undefined && /[\wäöüß]/i.test(c);

function before(lower: string[], count: number, text: string, anchored: boolean) {
  let end = text.length;
  let gap = false;
  for (let i = count - 1; i >= 0; i--) {
    const part = lower[i];
    if (!part) {
      gap = true;
      continue;
    }
    if (anchored && i === 0) {
      if (!text.startsWith(part)) return false;
      return gap ? text.slice(part.length, end).trim() !== "" : part.length === end;
    }
    const at = gap ? text.lastIndexOf(part, end - part.length - 1) : text.endsWith(part, end) ? end - part.length : -1;
    if (at < 0 || !text.slice(at + part.length, end).trim() === gap) return false;
    if (i === 0 && isWord(part[0]) && isWord(text[at - 1])) return false;
    end = at;
    gap = false;
  }
  return gap ? text.slice(0, end).trim() !== "" : true;
}

function partial(literal: string, text: string) {
  for (let length = Math.min(literal.length, text.length); length > 0; length--) if (text.endsWith(literal.slice(0, length))) return length;
  return 0;
}

function typesAt(index: Index, head: string, nested: boolean, own: boolean) {
  const types = new Set<string>();
  if (!head.trim()) return types;
  const look = (items: Item[], anchored: boolean) => {
    for (const { lower, parts } of items)
      for (let k = 0; k < lower.length - 1; k++) {
        const slot = parts[k + 1];
        if (!(anchored ? lower[k] : lower[k].trim()) || typeof slot === "string" || !head.endsWith(lower[k])) continue;
        const rest = head.slice(0, head.length - lower[k].length);
        if (k === 0 ? (anchored ? rest === "" : !isWord(rest.at(-1))) : before(lower, k, rest, anchored)) slotTypes(slot.slot).forEach((type) => types.add(type));
      }
  };
  if (!nested) {
    look(index.items.effect, true);
    look(index.items.section, true);
    if (/^(give|drop|equip) /.test(head) && types.has("object")) types.add("itemtype");
  }
  const left = /^(?:set|(?:else )?if|while) (.+) (?:to|is|is not|isn't|=|!=) $/.exec(head)?.[1];
  if (left) {
    let longest = 0;
    for (const { lower, returns } of index.items.expression) {
      const length = lower.join("").length;
      if (returns && length > longest && before(lower, lower.length, left, false)) {
        longest = length;
        types.add(returns);
      }
    }
  }
  if (!own && !types.size) {
    look(index.items.condition, false);
    look(index.items.expression, false);
  }
  return types;
}

export type Context = { line: string; headers: string[]; index: Index; variables: string[]; options: string[]; functions: string[] };

const properties: Record<string, string> = {
  trigger: "trigger:\n\t$0", permission: "permission: ${1:server.name}", "permission message": "permission message: $0", description: "description: $0", usage: "usage: $0", aliases: "aliases: /$0",
  "executable by": "executable by: ${1|players,console,players and console|}", cooldown: "cooldown: ${1:10 seconds}", "cooldown message": "cooldown message: $0", "cooldown bypass": "cooldown bypass: ${1:server.name}", "cooldown storage": "cooldown storage: {${1:cooldown::%player%}}", prefix: "prefix: $0",
  subcommand: "subcommand ${1:name}:\n\ttrigger:\n\t\t$0", suggestions: "suggestions:\n\t$0",
};

function parseFunction(source: string) {
  const m = /^(\w+)\((.*)\)/.exec(source);
  if (!m) return null;
  const params = m[2].split(/,(?![^[(]*[\])])/).map((p) => p.trim()).filter(Boolean);
  const needed = params.filter((p) => !/=|\boptional\b/.test(p)).map((p, i) => `\${${i + 1}:${escapeSnippet(p.split(":")[0].trim())}}`);
  return { name: m[1], insert: `${m[1]}(${needed.join(", ")})` };
}

export function suggest({ line, headers, index, variables, options, functions }: Context): Suggestion[] {
  const place = placeOf(line);
  const found = new Map<string, Suggestion>();
  const add = (s: Omit<Suggestion, "title" | "description" | "example"> & Partial<Suggestion>) => {
    const key = `${s.start} ${s.label.toLowerCase()}`;
    const old = found.get(key);
    if (!old || old.rank > s.rank) found.set(key, { title: "", description: "", example: "", ...s });
  };
  const sorted = () => [...found.values()].sort((a, b) => a.rank - b.rank || a.label.length - b.label.length).slice(0, MAX);

  if (place.mode === "string" || place.mode === "comment") return [];
  if (place.mode === "variable" || place.mode === "option") {
    const typed = line.slice(place.start).toLowerCase();
    const option = place.mode === "option";
    for (const name of option ? options : variables)
      if (name.toLowerCase().includes(typed)) add({ label: name, insert: escapeSnippet(name), start: place.start, kind: option ? "option" : "variable", rank: name.toLowerCase().startsWith(typed) ? 0 : 1, source: option ? "Option" : "Variable" });
    return sorted();
  }

  const nested = place.start > 0;
  const lead = nested ? place.start : line.length - line.trimStart().length;
  const text = masked(line.slice(lead)).toLowerCase();
  const word = /[\wäöüß-]*$/i.exec(text)![0];
  const wordStart = line.length - word.length;
  const first = !nested && !/\s/.test(text);
  const parent = headers[0] ?? "";
  const top = headers.at(-1) ?? "";

  const whole = (item: Item, rank: number, tail = "") =>
    add({ label: show(item.parts), insert: snippetOf(item.parts) + tail, start: wordStart, kind: item.kind, rank: rank + item.cost / 10, source: item.source, title: item.entry.name, description: item.entry.description, example: item.entry.example });

  const next = (item: Item, rank: number, anchored: boolean, tail = "") => {
    const { lower, parts } = item;
    for (let k = lower.length - 1; k >= 0; k--) {
      if (!lower[k]) continue;
      const length = partial(lower[k], text);
      if (!length || !before(lower, k, text.slice(0, text.length - length), anchored)) continue;
      if (k === 0 && (anchored ? length !== text.length : isWord(lower[0][0]) && isWord(text[text.length - length - 1]))) continue;
      if (k > 0 && !lower[k].slice(0, length).trim()) {
        const rest = lower[k].slice(length);
        if (!rest) continue;
      }
      if (length === lower[k].length) return;
      const cut = lower[k].slice(0, length).lastIndexOf(" ") + 1;
      const rest = [(parts[k] as string).slice(cut), ...parts.slice(k + 1)];
      add({ label: show(rest), insert: snippetOf(rest) + tail, start: line.length - (length - cut), kind: item.kind, rank: rank + item.cost / 10, source: item.source, title: item.entry.name, description: item.entry.description, example: item.entry.example });
      return;
    }
  };
  const starts = (item: Item) => !word || item.words.some((w) => w.startsWith(word));

  if (!nested && !headers.length) {
    for (const item of [...index.items.event, ...index.items.structure]) {
      if (first && starts(item)) add({ label: show(item.parts), insert: `${snippetOf(item.parts)}:\n\t$0`, start: lead, kind: item.kind, rank: (item.lower[0].startsWith(text) || item.lower[0].startsWith(`on ${text}`) ? 1 : 3) + item.cost / 10, source: item.source, title: item.entry.name, description: item.entry.description, example: item.entry.example });
      else if (!/^on\s+[\w-]*$/.test(text)) next(item, 1, true, ":\n\t$0");
    }
    for (const s of index.snippets) if (s.top && s.label.toLowerCase().startsWith(text)) add({ label: s.label, insert: s.insert, start: lead, kind: "snippet", rank: 0, source: s.source, description: s.description });
    if (/^(on|every|at)\s/.test(text))
      for (const item of index.items.event) if (word && item.words.some((w) => w.startsWith(word)) && /^on\s+[\w-]*$/.test(text)) add({ label: show(item.parts), insert: `${snippetOf(item.parts)}:\n\t$0`, start: lead, kind: "event", rank: (item.lower[0].startsWith(text) ? 1 : 2) + item.cost / 10, source: item.source, title: item.entry.name, description: item.entry.description, example: item.entry.example });
    return sorted();
  }

  if (!nested && /^(options|variables|aliases)$/i.test(parent)) return [];
  if (!nested && /^(command|subcommand)\s/i.test(parent)) {
    for (const [name, insert] of Object.entries(properties)) if (name.startsWith(text)) add({ label: name, insert, start: lead, kind: "property", rank: 0, source: "Command" });
    return sorted();
  }

  const event = index.events.find(({ match }) => match.test(top));
  const eventValues = event?.values ?? (/^command\s/i.test(top) ? ["player"] : []);
  const words = [wordStart - lead];
  for (let i = 0; i < 3 && text.slice(0, words[i]).trim(); i++) words.push(text.slice(0, words[i]).trimEnd().search(/\S+$/));
  const expected = words.map((end, i) => typesAt(index, text.slice(0, end), nested, i > 0));
  const slots = expected[0];
  const isCondition = /^(?:else\s+)?(?:parse\s+)?if\s|^(?:do\s+)?while\s/.test(text);
  const firstWord = /^[\wäöüß-]+/.exec(text)?.[0] ?? "";
  const conditions = !nested && (isCondition || !index.effectWords.has(firstWord) || first);

  if (!nested) {
    for (const item of index.items.effect) {
      if (first) {
        if (item.lower[0].startsWith(text)) whole(item, item.lower[0].indexOf(" ") === item.lower[0].length - 1 && item.parts.length > 1 ? (item.parts.length === 2 ? 0.3 : 0.6) : 1);
        else if (word.length > 1 && starts(item)) whole(item, 4);
      } else if (!isCondition) next(item, 0, true);
    }
    for (const item of index.items.section) {
      if (first ? item.lower[0]?.startsWith(text) : false) whole(item, 2, ":\n\t$0");
      else if (!first) next(item, 0.5, true, ":\n\t$0");
    }
    if (first) for (const s of index.snippets) if (!s.top && s.label.toLowerCase().startsWith(text)) add({ label: s.label, insert: s.insert, start: lead, kind: "snippet", rank: 0.5, source: s.source, description: s.description });
  }

  if (conditions)
    for (const item of index.items.condition) {
      if (item.lower[0]) {
        if (first || word) {
          if (word && item.lower[0].startsWith(word)) whole(item, isCondition ? 1 : 3);
        }
      }
      next(item, isCondition ? 0.8 : 1.5, false);
    }

  for (const item of index.items.expression) next(item, item.entry.name === COMMON ? 0.6 : 1.2, false);

  const wanted = new Set([...slots].flatMap((type) => [type, ...(SAME[type] ?? [])]));
  const fits = (type: string) => wanted.has(type);
  if (!first || word) {
    if (/\s$|^$|[(,]$/.test(text.slice(0, text.length - word.length))) {
      for (const item of index.items.expression) {
        if (!item.lower[0]) {
          if (word.length > 2 && fits(item.returns) && starts(item)) whole(item, 5);
        } else if (item.lower[0].startsWith(word)) whole(item, (item.returns && fits(item.returns) ? 1 : first ? 5 : 2.5) + (item.entry.name === COMMON ? -0.6 : 0));
        else if (word.length > 2 && starts(item)) whole(item, item.returns && fits(item.returns) ? 2 : 6);
      }
      for (const name of eventValues) {
        const rank = fits(typeKey(name)) ? 0.6 : first ? 4 : 2.2;
        const label = name.startsWith("past ") ? `past event-${name.slice(5)}` : `event-${name}`;
        if (label.includes(word)) add({ label, insert: label, start: wordStart, kind: "value", rank, source: "Event value" });
        if (name === "player" && name.startsWith(word)) add({ label: name, insert: name, start: wordStart, kind: "value", rank: rank - 0.3, source: "Event value" });
      }
      for (const [type, list] of index.values) {
        words.forEach((at, i) => {
          const typed = text.slice(at);
          const match = expected[i].has(type) || (type === "itemtype" && expected[i].has("item")) || (type === "entitytype" && expected[i].has("entitydata"));
          if (!match && (i > 0 || word.length < 3 || first)) return;
          for (const { value, type: name, source } of list) {
            const hit = value.toLowerCase().startsWith(typed) ? 0 : match && i === 0 && value.toLowerCase().includes(typed) ? 1 : -1;
            if (hit >= 0) add({ label: value, insert: escapeSnippet(value), start: lead + at, kind: "value", rank: (match ? 0.8 : 3) + hit - i / 10, source: `${name} · ${source}` });
          }
        });
      }
      for (const name of variables) if (word && !first && name.toLowerCase().startsWith(word)) add({ label: `{${name}}`, insert: escapeSnippet(`{${name}}`), start: wordStart, kind: "variable", rank: 2, source: "Variable" });
      const calls: [string, Entry | null][] = [...functions.map((f): [string, null] => [f, null]), ...index.functions.map((f): [string, Entry] => [f.patterns[0], f])];
      for (const [source, entry] of calls) {
        const call = parseFunction(source);
        if (call?.name.toLowerCase().startsWith(word)) add({ label: source, insert: call.insert, start: wordStart, kind: "function", rank: entry ? 3 : 0.7, source: entry ? "Function · Skript" : "Your function", title: entry?.name, description: entry?.description, example: entry?.example });
      }
    }
  }
  return sorted();
}

export function headersOf(lines: string[], line: number) {
  const indent = (text: string) => text.length - text.trimStart().length;
  const headers: string[] = [];
  let level = indent(lines[line]);
  for (let i = line - 1; i >= 0 && level > 0; i--) {
    const text = lines[i];
    if (!text.trim() || text.trimStart().startsWith("#") || indent(text) >= level) continue;
    level = indent(text);
    headers.push(text.trim().replace(/\s*#(?![0-9a-f]{6}).*$/i, "").replace(/:$/, ""));
  }
  return headers;
}

export function namesIn(sources: string[], current: string) {
  const variables = new Set<string>();
  const collect = (source: string, local: boolean) => {
    for (const [, name] of source.matchAll(/\{([^{}@\n][^{}\n]*)\}/g)) if (name.startsWith("_") === local && !/^\s|"/.test(name)) variables.add(name);
  };
  collect(current, true);
  collect(current, false);
  for (const source of sources) collect(source, false);
  const functions = new Set<string>();
  for (const source of [current, ...sources])
    for (const [, local, call] of source.matchAll(/^(local\s+)?function\s+(\w+\([^\n]*?\)(?:\s*(?:::|returns|->)\s*[^:\n]+)?)\s*:\s*(?:#.*)?$/gim)) if (!local || source === current) functions.add(call);
  const options = new Set<string>();
  let inside = false;
  for (const text of current.split(/\r?\n/)) {
    if (/^\S/.test(text)) inside = /^options:/i.test(text);
    else if (inside) {
      const name = /^\s+([^#:\s][^:]*):/.exec(text)?.[1];
      if (name) options.add(name.trim());
    }
  }
  return { variables: [...variables], functions: [...functions], options: [...options] };
}
