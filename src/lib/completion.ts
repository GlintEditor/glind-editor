import type * as Monaco from "monaco-editor";
import type { Extension } from "./extensions";
import { buildIndex, headersOf, namesIn, suggest, type Index, type Kind } from "./suggest";

export function registerCompletion(monaco: typeof Monaco, extensions: () => Extension[], sources: () => string[]) {
  const K = monaco.languages.CompletionItemKind;
  const kinds: Record<Kind, Monaco.languages.CompletionItemKind> = {
    event: K.Event, effect: K.Function, condition: K.Operator, expression: K.Value, section: K.Module, function: K.Method,
    value: K.EnumMember, variable: K.Variable, option: K.Constant, property: K.Property, snippet: K.Snippet,
  };
  let built: { from: Extension[]; index: Index } | null = null;

  return monaco.languages.registerCompletionItemProvider("skript", {
    triggerCharacters: ["{", "@", "%", "'", "-", ":"],
    provideCompletionItems(model, position) {
      const from = extensions();
      if (built?.from !== from) built = { from, index: buildIndex(from) };
      const line = model.getLineContent(position.lineNumber);
      const lines = model.getLinesContent();
      const names = namesIn(sources(), model.getValue());
      const typed = line.slice(0, position.column - 1);
      const here = /\{([^{}]*)$/.exec(typed)?.[1];
      const after = line.slice(position.column - 1);
      const list = suggest({ line: typed, headers: headersOf(lines, position.lineNumber - 1), index: built.index, ...names, variables: names.variables.filter((name) => name !== here) });
      return {
        incomplete: true,
        suggestions: list.map((s, i) => {
          const brace = (s.kind === "option" || s.kind === "variable") && !s.label.startsWith("{") && !after.startsWith("}") ? "\\}" : "";
          const documentation = [s.title && `**${s.title}**`, s.description, s.example && `\`\`\`skript\n${s.example}\n\`\`\``].filter(Boolean).join("\n\n");
          return {
            label: { label: s.label, description: s.source },
            insertText: s.insert + brace,
            kind: kinds[s.kind],
            documentation: documentation ? { value: documentation } : undefined,
            sortText: String(i).padStart(4, "0"),
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range: new monaco.Range(position.lineNumber, s.start + 1, position.lineNumber, position.column),
          };
        }),
      };
    },
  });
}
