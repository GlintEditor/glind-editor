import { FileCode, Puzzle, SquareFunction, Zap, type LucideIcon } from "lucide-react";
import { isExtension, type FileEntry } from "../lib/backend";
import { outline, type OutlineItem } from "../lib/skript";
import { isDisabled } from "../lib/workspace";

type Kind = OutlineItem["kind"];

export const looks: Record<Kind, { icon: LucideIcon; color: string; label: string }> = {
  event: { icon: Zap, color: "text-event", label: "Events" },
  command: { icon: FileCode, color: "text-command", label: "Commands" },
  function: { icon: SquareFunction, color: "text-function", label: "Functions" },
  section: { icon: FileCode, color: "text-white/65", label: "Skript" },
};

const known = new WeakMap<FileEntry, Kind>();

function mainKind(file: FileEntry): Kind {
  let kind = known.get(file);
  if (!kind) {
    const counts = { event: 0, command: 0, function: 0 };
    for (const item of outline(file.content)) if (item.kind !== "section") counts[item.kind]++;
    const [top, count] = Object.entries(counts).reduce((best, next) => (next[1] > best[1] ? next : best));
    kind = count ? (top as Kind) : "section";
    known.set(file, kind);
  }
  return kind;
}

export const kindLabel = (file: FileEntry) => looks[mainKind(file)].label;

export default function ScriptIcon({ file }: { file: FileEntry }) {
  if (isExtension(file.path)) return <Puzzle size={18} strokeWidth={1.75} className="flex-none text-function" />;
  const { icon: Icon, color } = looks[mainKind(file)];
  return <Icon size={18} strokeWidth={1.75} className={`flex-none ${isDisabled(file.path) ? "text-white/40" : color}`} />;
}
