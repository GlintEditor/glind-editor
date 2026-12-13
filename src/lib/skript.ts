import type * as Monaco from "monaco-editor";
import type { Extension } from "./extensions";
import { expand } from "./pattern";
import type { Mode } from "./settings";

export type OutlineItem = { kind: "event" | "command" | "function" | "section"; label: string; line: number };

export function outline(source: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  source.split("\n").forEach((raw, i) => {
    const m = /^([^\s#].*):\s*(?:#.*)?$/.exec(raw.trimEnd());
    if (!m) return;
    const text = m[1];
    const line = i + 1;
    if (/^command\s/i.test(text)) items.push({ kind: "command", label: text.slice(8).trim(), line });
    else if (/^(local\s+)?function\s/i.test(text)) items.push({ kind: "function", label: text.replace(/^(local\s+)?function\s+/i, ""), line });
    else if (/^(options|variables|aliases)$/i.test(text)) items.push({ kind: "section", label: text, line });
    else items.push({ kind: "event", label: text, line });
  });
  return items;
}

const literals = (syntax: string) =>
  expand(syntax, 6).map(({ parts }) => parts.map((part) => (typeof part === "string" ? part.replace(/:$/, "").trim() : "")).reduce((longest, part) => (part.length > longest.length ? part : longest), ""));

function anyOf(syntaxes: string[], before = "") {
  const words = [...new Set(syntaxes.flatMap(literals))].filter((w) => w.length > 1).sort((a, b) => b.length - a.length);
  if (!words.length) return null;
  return new RegExp(`${before}(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&").replace(/\s+/g, "\\s+")).join("|")})(?![\\wäöüß])`);
}

function language(extensions: Extension[]): Monaco.languages.IMonarchLanguage {
  const all = (key: "events" | "effects" | "conditions" | "expressions" | "types") => extensions.flatMap((e) => e[key].flatMap((entry) => entry.patterns));
  const rules = (...list: [RegExp | null, Monaco.languages.IMonarchLanguageAction][]) =>
    list.filter((r): r is [RegExp, Monaco.languages.IMonarchLanguageAction] => r[0] !== null);
  return {
    ignoreCase: true,
    defaultToken: "",
    tokenizer: {
      root: [
        [/^\s*###\s*$/, "comment", "@block"],
        ...rules([anyOf(all("events"), "^"), "section"], [anyOf(all("effects"), "^(\\s+)"), ["", "effect"] as unknown as Monaco.languages.IMonarchLanguageAction]),
        [/^(options|variables|aliases)(?=\s*:)/, "section"],
        [/^((?:local\s+)?function)(\s+)(\w+)/, ["section", "", "function"]],
        [/^(command)(\s+)(\/?[^\s:<\[]+)/, ["section", "", "function"]],
        [/^(?:on|at|every)\b[^:#"]*/, "section"],
        [/^[^\s#"{][^#"]*(?=:\s*(?:#.*)?$)/, "section"],
        [/^(\s+)(trigger|description|usage|permission message|permission|executable by|aliases|cooldown message|cooldown bypass|cooldown storage|cooldown|prefix)(?=\s*:)/, ["", "property"]],
        [/^(\s+)(send|message|broadcast|set|add|remove|delete|clear|give|teleport|cancel|kill|play|execute|make|open|close|heal|damage|kick|ban|spawn|drop|equip|push|strike|reset|apply|show|hide|log|increase|reduce|enchant|feed|shoot|launch|ignite|extinguish|respawn|run|load|unload|create|toggle|swap|lead|mount|dismount|unban|op|deop|damage|repair|force|connect|format|register|unregister|copy|replace)\b/, ["", "effect"]],
        { include: "@expr" },
      ],
      block: [
        [/^\s*###\s*$/, "comment", "@pop"],
        [/.*/, "comment"],
      ],
      expr: [
        ...rules([anyOf(all("conditions")), "keyword"], [anyOf(all("expressions")), "function"], [anyOf(all("types")), "type"]),
        [/##/, ""],
        [/#.*$/, "comment"],
        [/[&§]([0-9a-f])/, { token: "code.$1" }],
        [/[&§](#[0-9a-f]{6}|[k-orx])/, "string.code"],
        [/"/, "string", "@string"],
        [/\{@[^}]*\}/, "option"],
        [/\{/, "variable", "@variable"],
        [/\b(if|else|loop|while|stop|return|exit|continue|wait|parse|chance of)\b/, "keyword"],
        [/\b(is|are|isn't|aren't|not|and|or|to|from|of|with|contains|has|have|does|doesn't|than|between|for|in|as|named|due)\b/, "operator"],
        [/\b(true|false|yes|no|now)\b/, "number"],
        [/\b\d+(\.\d+)?(\s+(ticks?|seconds?|minutes?|hours?|days?|weeks?))?\b/, "number"],
        [/\b(?:event|loop)-[\w-]+/, "object"],
        [/\barg(?:ument)?s?(?:-\d+|\s+\d+)?\b/, "object"],
        [/\b(?:all players|players?|victim|attacker|shooter|projectile|console|sender|server|worlds?|entity|entities|block|location|inventory|tool|uuid)\b/, "object"],
        [/<[^>\s][^>]*>/, "type"],
        [/\b[a-z_]\w*(?=\()/, "function"],
        [/[a-zäöüß_][\wäöüß]*/, ""],
      ],
      string: [
        [/""/, "string"],
        [/"/, "string", "@pop"],
        [/[&§]([0-9a-f])/, { token: "code.$1" }],
        [/[&§](#[0-9a-f]{6}|[k-orx])/, "string.code"],
        [/<\/?[a-z_#][^>"]*>/, "string.code"],
        [/\{@[^}]*\}/, "option"],
        [/%%/, "string"],
        [/%/, "string.code", "@interpolation"],
        [/[^"&§<%{]+/, "string"],
        [/./, "string"],
      ],
      interpolation: [
        [/%/, "string.code", "@pop"],
        [/(?=")/, "", "@pop"],
        { include: "@expr" },
      ],
      variable: [
        [/\}/, "variable", "@pop"],
        [/\{/, "variable", "@push"],
        [/::/, "operator"],
        [/%[^%{}]*%/, "variable.inner"],
        [/[^{}:%]+/, "variable"],
        [/./, "variable"],
      ],
    },
  };
}

export function registerSkript(monaco: typeof Monaco) {
  if (monaco.languages.getLanguages().some((l) => l.id === "skript")) return;
  monaco.languages.register({ id: "skript", extensions: [".sk"] });
  monaco.languages.setMonarchTokensProvider("skript", language([]));
  monaco.languages.setLanguageConfiguration("skript", {
    comments: { lineComment: "#" },
    colorizedBracketPairs: [],
    brackets: [["{", "}"], ["(", ")"], ["[", "]"]],
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "(", close: ")" },
      { open: '"', close: '"', notIn: ["string", "comment"] },
    ],
    onEnterRules: [{ beforeText: /^\s*[^#\s].*:\s*$/, action: { indentAction: monaco.languages.IndentAction.Indent } }],
    folding: { offSide: true },
  });
}

const chat = ["#000000", "#0000aa", "#00aa00", "#00aaaa", "#aa0000", "#aa00aa", "#ffaa00", "#aaaaaa", "#555555", "#5555ff", "#55ff55", "#55ffff", "#ff5555", "#ff55ff", "#ffff55", "#ffffff"];
const chatDark: Record<number, string> = { 0: "#777777", 1: "#6b6bff", 4: "#e05555", 5: "#d45ad4", 8: "#8c8c8c", 9: "#8080ff" };
const chatLight: Record<number, string> = { 2: "#007a00", 3: "#007878", 6: "#945f00", 7: "#666666", 10: "#157a15", 11: "#007a7a", 12: "#c22525", 13: "#b025b0", 14: "#7a6a00", 15: "#666666" };

const dark = {
  text: "#d6d7db", muted: "#9a9ca5", comment: "#7d808a", effect: "#6cb6ff", keyword: "#d58fe8",
  function: "#e8c77a", string: "#93c978", stringCode: "#6f9460", variable: "#f08d7a", object: "#6fd0c2", number: "#e5a15f",
};

const light: typeof dark = {
  text: "#26272b", muted: "#63656e", comment: "#737680", effect: "#0b69b8", keyword: "#8f35ab",
  function: "#835c00", string: "#2f7a1f", stringCode: "#64805a", variable: "#bb3a24", object: "#0b7066", number: "#a0530a",
};

export function highlightExtensions(monaco: typeof Monaco, extensions: Extension[]) {
  monaco.languages.setMonarchTokensProvider("skript", language(extensions));
}

export function registerJson(monaco: typeof Monaco) {
  if (monaco.languages.getLanguages().some((l) => l.id === "json")) return;
  monaco.languages.register({ id: "json", extensions: [".json"] });
  monaco.languages.setMonarchTokensProvider("json", {
    tokenizer: {
      root: [
        [/"(?:[^"\\]|\\.)*"(?=\s*:)/, "effect"],
        [/"(?:[^"\\]|\\.)*"/, "string"],
        [/-?\d+(?:\.\d+)?/, "number"],
        [/\b(?:true|false|null)\b/, "keyword"],
      ],
    },
  });
  monaco.languages.setLanguageConfiguration("json", {
    brackets: [["{", "}"], ["[", "]"]],
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "[", close: "]" },
      { open: '"', close: '"', notIn: ["string"] },
    ],
  });
}

export function applyTheme(monaco: typeof Monaco, accent: string, mode: Mode) {
  const isLight = mode === "light";
  const code = isLight ? light : dark;
  const tint = (alpha: string) => (isLight ? "#000000" : "#ffffff") + alpha;
  const rule = (token: string, color: string, fontStyle?: string) => ({ token, foreground: color.slice(1), fontStyle });
  monaco.editor.defineTheme("skript", {
    base: isLight ? "vs" : "vs-dark",
    inherit: true,
    rules: [
      rule("", code.text),
      rule("comment", code.comment, "italic"),
      rule("section", accent, "bold"),
      rule("property", code.muted),
      rule("effect", code.effect),
      rule("keyword", code.keyword),
      rule("operator", code.muted),
      rule("function", code.function),
      rule("type", code.number),
      rule("number", code.number),
      rule("string", code.string),
      rule("string.code", code.stringCode),
      ...chat.map((color, i) => rule(`code.${i.toString(16)}`, (isLight ? chatLight : chatDark)[i] ?? color, "bold")),
      rule("code", code.stringCode),
      rule("object", code.object),
      rule("variable", code.variable),
      rule("variable.inner", code.text),
      rule("option", code.number),
    ],
    colors: {
      "editor.background": "#00000000",
      "editorGutter.background": "#00000000",
      "minimap.background": "#00000000",
      "editor.foreground": code.text,
      "editorCursor.foreground": accent,
      "editor.selectionBackground": accent + "4d",
      "editor.inactiveSelectionBackground": accent + "26",
      "editor.lineHighlightBackground": tint("0a"),
      "editor.lineHighlightBorder": "#00000000",
      "editorLineNumber.foreground": code.comment,
      "editorLineNumber.activeForeground": code.text,
      "editorIndentGuide.background1": tint("12"),
      "editorIndentGuide.activeBackground1": tint("30"),
      "editorWidget.background": { light: "#ffffff", dark: "#1c1c1f", oled: "#121214" }[mode],
      "editorWidget.border": tint("1a"),
      "editorSuggestWidget.foreground": tint("a0"),
      "editorSuggestWidget.selectedForeground": code.text,
      "editorSuggestWidget.selectedBackground": accent + "33",
      "editorSuggestWidget.highlightForeground": accent,
      "editorSuggestWidget.focusHighlightForeground": accent,
      "list.hoverBackground": tint("0d"),
      "scrollbar.shadow": "#00000000",
      "scrollbarSlider.background": tint("18"),
      "scrollbarSlider.hoverBackground": tint("28"),
      "scrollbarSlider.activeBackground": tint("38"),
      "editorOverviewRuler.border": "#00000000",
      focusBorder: "#00000000",
    },
  });
  monaco.editor.setTheme("skript");
}
