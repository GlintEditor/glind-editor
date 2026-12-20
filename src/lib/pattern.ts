export type Part = string | { slot: string };
export type Phrase = { parts: Part[]; cost: number };

type Node = { text: string } | { slot: string } | { options: Node[][]; optional: boolean };
type Way = { parts: Part[]; cost: number };

const SLOT = /^%([a-z*\-~@!][\w\s/*\-~@!,.]*)%/i;
const TAG = /^(?:\w*:(?=[^\s:])|\d+¦)/;

function parse(source: string): Node[] {
  let at = 0;

  function sequence(end: string): Node[][] {
    const options: Node[][] = [[]];
    const text = (value: string) => {
      const nodes = options.at(-1)!;
      const last = nodes.at(-1);
      if (last && "text" in last) last.text += value;
      else nodes.push({ text: value });
    };
    const skipTag = () => (at += TAG.exec(source.slice(at))?.[0].length ?? 0);
    if (end) skipTag();
    while (at < source.length) {
      const c = source[at];
      if (c === end) break;
      if (c === "\\" && at + 1 < source.length) {
        text(source[at + 1]);
        at += 2;
      } else if (c === "[" || c === "(") {
        at++;
        const inner = sequence(c === "[" ? "]" : ")");
        at++;
        options.at(-1)!.push({ options: inner, optional: c === "[" });
      } else if (c === "|" && end) {
        at++;
        options.push([]);
        skipTag();
      } else if (c === "<" && source.indexOf(">", at) > 0) {
        let depth = 0;
        while (at < source.length) {
          if (source[at] === "\\") at++;
          else if (source[at] === "<") depth++;
          else if (source[at] === ">" && --depth === 0) break;
          at++;
        }
        at++;
        options.at(-1)!.push({ slot: "…" });
      } else {
        const slot = c === "%" ? SLOT.exec(source.slice(at)) : null;
        if (slot) options.at(-1)!.push({ slot: slot[1].replace(/^[-*~]+|@-?\d+$/g, "") });
        else text(c);
        at += slot ? slot[0].length : 1;
      }
    }
    return options;
  }

  return sequence("")[0];
}

const joined = (a: Part[], b: Part[]): Part[] =>
  typeof a.at(-1) === "string" && typeof b[0] === "string" ? [...a.slice(0, -1), (a.at(-1) as string) + b[0], ...b.slice(1)] : [...a, ...b];

function ways(nodes: Node[], limit: number): Way[] {
  let all: Way[] = [{ parts: [], cost: 0 }];
  for (const node of nodes) {
    let next: Way[];
    if ("text" in node) next = [{ parts: [node.text], cost: 0 }];
    else if ("slot" in node) next = [{ parts: [node], cost: 0 }];
    else {
      const inner = node.options.flatMap((option, i) => ways(option, limit).map((way) => ({ ...way, cost: way.cost + i + (node.optional ? 1 : 0) })));
      next = node.optional ? [{ parts: [], cost: 0 }, ...inner] : inner;
    }
    all = all.flatMap((a) => next.map((b) => ({ parts: joined(a.parts, b.parts), cost: a.cost + b.cost })));
    if (all.length > limit) all = all.sort((a, b) => a.cost - b.cost).slice(0, limit);
  }
  return all;
}

function tidy(parts: Part[]): Part[] {
  const result: Part[] = [];
  parts.forEach((part, i) => {
    if (typeof part !== "string") return void result.push(part);
    let text = part.replace(/\s+/g, " ").replace(/ ([,)])/g, "$1");
    if (i === 0) text = text.trimStart();
    if (i === parts.length - 1) text = text.trimEnd();
    if (text) result.push(text);
  });
  return result;
}

export const show = (parts: Part[]) => parts.map((part) => (typeof part === "string" ? part : `%${part.slot}%`)).join("");

export function expand(pattern: string, limit = 16): Phrase[] {
  const source = pattern.trim().replace(/\[(?:the|an?)\] ?/gi, "").replace(/%'\[s\]/g, "%'s");
  const seen = new Set<string>();
  return ways(parse(source), limit)
    .sort((a, b) => a.cost - b.cost)
    .map(({ parts, cost }) => ({ parts: tidy(parts), cost }))
    .filter(({ parts }) => {
      const key = show(parts);
      if (!parts.some((part) => typeof part === "string") || key.startsWith("%…%") || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function typeKey(name: string) {
  const word = name.toLowerCase().replace(/[^a-z]/g, "");
  if (word === "string" || word === "strings" || word === "texts") return "text";
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (/(?:ss|x|ch)es$/.test(word)) return word.slice(0, -2);
  return word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
}

export const slotTypes = (slot: string) => slot.split("/").map(typeKey);
