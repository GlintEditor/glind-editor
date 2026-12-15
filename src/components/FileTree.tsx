import { useState, type DragEvent, type FormEvent, type KeyboardEvent, type MouseEvent } from "react";
import { ChevronRight, CircleSlash, FilePlus, Folder as FolderIcon, FolderOpen, FolderPlus, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { confirm } from "../lib/confirm";
import type { Problems } from "../lib/problems";
import { fileName, isDisabled, workspace, type ScriptFile } from "../lib/workspace";
import Collapse from "./Collapse";
import Menu, { type MenuItem } from "./Menu";
import type { Naming } from "./NameField";
import ScriptIcon, { kindLabel } from "./ScriptIcon";
import { row, rowIdle, rowOn } from "./rows";

type Folder = { path: string; folders: Map<string, Folder>; files: ScriptFile[] };
type Item = { path: string; folder: boolean };

function toTree(files: ScriptFile[], folders: string[]) {
  const root: Folder = { path: "", folders: new Map(), files: [] };
  const enter = (parts: string[]) => {
    let folder = root;
    for (const part of parts) {
      let next = folder.folders.get(part);
      if (!next) {
        next = { path: folder.path ? `${folder.path}/${part}` : part, folders: new Map(), files: [] };
        folder.folders.set(part, next);
      }
      folder = next;
    }
    return folder;
  };
  for (const path of folders) enter(path.split("/"));
  for (const file of files) enter(file.path.split("/").slice(0, -1)).files.push(file);
  return root;
}

const parentOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

type Props = {
  files: ScriptFile[];
  folders: string[];
  problems: Problems;
  active: string | null;
  closed: Set<string>;
  onToggle: (folder: string) => void;
  onOpen: (path: string) => void;
  onNew: (kind: Naming, folder: string) => void;
  onError: (message: string) => void;
};

type Shared = Omit<Props, "files" | "folders" | "onNew" | "onError"> & {
  renaming: string | null;
  over: string | null;
  onMenu: (e: MouseEvent, item: Item) => void;
  onKey: (e: KeyboardEvent, item: Item) => void;
  onRename: (item: Item, name: string) => Promise<void>;
  onCancel: () => void;
  onDrag: (item: Item) => void;
  onOver: (e: DragEvent, folder: string) => void;
  onDrop: (e: DragEvent, folder: string) => void;
};

export default function FileTree({ files, folders, onNew, onError, ...props }: Props) {
  const [menu, setMenu] = useState<(Item & { x: number; y: number }) | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dragged, setDragged] = useState<Item | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const act = (work: Promise<void>) => work.then(() => onError(""), (e) => onError(String(e)));

  async function remove({ path, folder }: Item) {
    const yes = await confirm({
      title: `Delete “${fileName(path)}”?`,
      text: folder ? "The folder and everything in it is moved to the recycle bin." : "The script is moved to the recycle bin.",
      action: "Delete",
      danger: true,
    });
    if (yes) act(workspace.remove(path, folder));
  }

  function toggleDisabled({ path, folder }: Item) {
    const name = fileName(path);
    act(workspace.rename(path, parentOf(path) + (name.startsWith("-") ? name.slice(1) : `-${name}`), folder));
  }

  async function rename({ path, folder }: Item, input: string) {
    let name = input.trim().replaceAll("\\", "/").replace(/\/+$/, "");
    if (name && !folder) name = name.replace(/(\.sk)?$/i, ".sk");
    if (name) await workspace.rename(path, name.startsWith("/") ? name.slice(1) : parentOf(path) + name, folder);
    onError("");
    setRenaming(null);
  }

  function items(item: Item): MenuItem[] {
    const off = fileName(item.path).startsWith("-");
    return [
      ...(item.folder
        ? [
            { icon: FilePlus, label: "New script", run: () => onNew("script", `${item.path}/`) },
            { icon: FolderPlus, label: "New folder", run: () => onNew("folder", `${item.path}/`) },
          ]
        : []),
      { icon: Pencil, label: "Rename", hint: "F2", run: () => setRenaming(item.path) },
      { icon: off ? RotateCcw : CircleSlash, label: off ? "Enable" : "Disable", run: () => toggleDisabled(item) },
      { icon: Trash2, label: "Delete", hint: "Del", danger: true, run: () => remove(item) },
    ];
  }

  const allowed = (folder: string) =>
    dragged !== null && parentOf(dragged.path) !== (folder && `${folder}/`) && !(dragged.folder && `${folder}/`.startsWith(`${dragged.path}/`));

  const shared: Shared = {
    ...props,
    renaming,
    over,
    onCancel: () => setRenaming(null),
    onRename: rename,
    onMenu: (e, item) => {
      e.preventDefault();
      const box = e.currentTarget.getBoundingClientRect();
      const byKey = e.clientX === 0 && e.clientY === 0;
      setMenu({ ...item, x: byKey ? box.left + 24 : e.clientX, y: byKey ? box.bottom : e.clientY });
    },
    onKey: (e, item) => {
      if (e.key === "F2") setRenaming(item.path);
      else if (e.key === "Delete") remove(item);
      else return;
      e.preventDefault();
    },
    onDrag: setDragged,
    onOver: (e, folder) => {
      e.stopPropagation();
      if (!allowed(folder)) return setOver(null);
      e.preventDefault();
      setOver(folder);
    },
    onDrop: (e, folder) => {
      e.stopPropagation();
      e.preventDefault();
      if (dragged && allowed(folder)) act(workspace.rename(dragged.path, (folder && `${folder}/`) + fileName(dragged.path), dragged.folder));
      setDragged(null);
      setOver(null);
    },
  };

  return (
    <div
      className={`min-h-full rounded-lg pb-6 ${over === "" ? "bg-mark/12" : ""}`}
      onDragOver={(e) => shared.onOver(e, "")}
      onDrop={(e) => shared.onDrop(e, "")}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(null)}
      onDragEnd={() => { setDragged(null); setOver(null); }}
    >
      <Level folder={toTree(files, folders)} depth={0} {...shared} />
      {menu && <Menu x={menu.x} y={menu.y} items={items(menu)} onClose={() => setMenu(null)} />}
    </div>
  );
}

const STEP = 16;
const ARROW = 14;
const GAP = 8;

function Level({ folder, depth, ...props }: Shared & { folder: Folder; depth: number }) {
  const { active, closed, problems, renaming, over, onToggle, onOpen, onMenu, onKey, onRename, onCancel, onDrag, onOver, onDrop } = props;
  const left = 6 + depth * STEP;
  const handlers = (item: Item) => ({
    draggable: true,
    onContextMenu: (e: MouseEvent) => onMenu(e, item),
    onKeyDown: (e: KeyboardEvent) => onKey(e, item),
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.setData("text/plain", item.path);
      e.dataTransfer.effectAllowed = "move";
      onDrag(item);
    },
  });

  return (
    <AnimatePresence initial={false}>
      {[...folder.folders].sort(([a], [b]) => a.localeCompare(b)).map(([name, child]) => {
        const open = !closed.has(child.path);
        const Icon = open ? FolderOpen : FolderIcon;
        const item = { path: child.path, folder: true };
        return (
          <Collapse key={`${child.path}/`}>
            <div className={`relative rounded-lg ${over === child.path ? "bg-mark/16" : ""}`} onDragOver={(e) => onOver(e, child.path)} onDrop={(e) => onDrop(e, child.path)}>
              {renaming === child.path ? (
                <Rename item={item} left={left} onRename={onRename} onCancel={onCancel} />
              ) : (
                <button className={`${row} ${rowIdle}`} style={{ paddingLeft: left }} aria-expanded={open} title={child.path} onClick={() => onToggle(child.path)} {...handlers(item)}>
                  <ChevronRight size={ARROW} className={`flex-none text-white/65 transition-transform ${open ? "rotate-90" : ""}`} />
                  <Icon size={18} strokeWidth={1.75} className={`flex-none ${isDisabled(child.path) ? "text-white/40" : "text-folder"}`} />
                  <span className={`truncate ${isDisabled(child.path) ? "line-through opacity-75" : ""}`}>{name}</span>
                </button>
              )}
              <AnimatePresence initial={false}>
                {open && (
                  <Collapse key="children" className="relative">
                    <span className="pointer-events-none absolute inset-y-0 w-px bg-white/12" style={{ left: left + ARROW / 2 }} />
                    <Level folder={child} depth={depth + 1} {...props} />
                  </Collapse>
                )}
              </AnimatePresence>
            </div>
          </Collapse>
        );
      })}
      {folder.files.map((file) => {
        const { path } = file;
        const item = { path, folder: false };
        if (renaming === path) return <Collapse key={path}><Rename item={item} left={left + ARROW + GAP} onRename={onRename} onCancel={onCancel} /></Collapse>;
        const disabled = isDisabled(path);
        const on = path === active;
        const found = problems.get(path)?.length ?? 0;
        return (
          <Collapse key={path}>
            <button
              className={`${row} ${on ? rowOn : rowIdle}`}
              style={{ paddingLeft: left + ARROW + GAP }}
              aria-current={on || undefined}
              title={disabled ? `${path} – disabled because the name starts with -` : `${path} – ${kindLabel(file)}`}
              onClick={() => onOpen(path)}
              {...handlers(item)}
            >
              <ScriptIcon file={file} />
              <span className={`flex-1 truncate ${disabled ? "line-through opacity-75" : ""} ${file.problem || found ? "text-danger" : ""}`}>{fileName(path)}</span>
              {found > 0 && <span className="flex-none text-xs text-danger tabular-nums" title={found === 1 ? "1 problem" : `${found} problems`}>{found}</span>}
            </button>
          </Collapse>
        );
      })}
    </AnimatePresence>
  );
}

function Rename({ item, left, onRename, onCancel }: { item: Item; left: number } & Pick<Shared, "onRename" | "onCancel">) {
  const [name, setName] = useState(fileName(item.path).replace(/\.sk$/i, ""));
  const [error, setError] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onRename(item, name).catch((message) => setError(String(message)));
  };
  return (
    <form style={{ paddingLeft: left }} onSubmit={submit}>
      <input
        className="h-7 w-full rounded-md bg-white/8 px-2 text-sm select-text"
        type="text"
        aria-label="New name"
        spellCheck={false}
        autoFocus
        value={name}
        onFocus={(e) => e.target.select()}
        onChange={(e) => { setName(e.target.value); setError(""); }}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
        onBlur={onCancel}
      />
      {error && <p className="px-2 py-1 text-xs text-danger" role="alert">{error}</p>}
    </form>
  );
}
