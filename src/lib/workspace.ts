import { useSyncExternalStore } from "react";
import { backend, EXT, isExtension, type Addon, type FileEntry, type WorkspaceData } from "./backend";
import { template } from "./extensions";

export const fileName = (path: string) => path.replace(EXT, "").split("/").at(-1)!;
export const isDisabled = (path: string) => !isExtension(path) && path.split("/").some((part) => part.startsWith("-"));

export type ScriptFile = FileEntry & { saved: string; problem: string | null };
export type Target = { path: string; line: number };

type Opened = { tabs: string[]; active: string | null };
type State = Opened & {
  session: number;
  name: string | null;
  files: ScriptFile[];
  folders: string[];
  addons: Addon[];
  target: Target | null;
  ready: boolean;
  picking: boolean;
  error: string | null;
};

const SAVE_DELAY = 500;

const toFile = (file: FileEntry): ScriptFile => ({ ...file, saved: file.content, problem: null });
const isDirty = (file: ScriptFile) => file.content !== file.saved;
const isBlocked = (file: ScriptFile) => file.problem === "conflict" || file.problem === "missing";
const byPath = (a: FileEntry, b: FileEntry) => a.path.toLowerCase().localeCompare(b.path.toLowerCase());

function closeTabs({ tabs, active }: Opened, gone: (path: string) => boolean): Opened {
  const left = tabs.filter((path) => !gone(path));
  if (!active || !gone(active)) return { tabs: left, active };
  const at = tabs.indexOf(active);
  const next = tabs.slice(at).find((path) => !gone(path)) ?? left.at(-1) ?? null;
  return { tabs: left, active: next };
}

class Workspace {
  #state: State = { session: 0, name: null, files: [], folders: [], addons: [], tabs: [], active: null, target: null, ready: false, picking: false, error: null };
  #listeners = new Set<() => void>();
  #timers = new Map<string, ReturnType<typeof setTimeout>>();
  #running = new Map<string, Promise<void>>();
  #refreshing: Promise<void> | null = null;
  #started = false;
  #generation = 0;
  #folderChanges = 0;
  #moves = 0;

  get = () => this.#state;

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  #set(change: Partial<State>) {
    this.#state = { ...this.#state, ...change };
    this.#listeners.forEach((listener) => listener());
  }

  #file(path: string) {
    return this.#state.files.find((file) => file.path === path);
  }

  #patch(path: string, change: Partial<ScriptFile>) {
    this.#set({ files: this.#state.files.map((file) => (file.path === path ? { ...file, ...change } : file)) });
  }

  start = async () => {
    if (this.#started) return;
    this.#started = true;
    const fail = (e: unknown) => {
      this.#set({ error: String(e) });
      return null;
    };
    const [data, extensions] = await Promise.all([backend.restore().catch(fail), backend.extensions().catch(fail)]);
    this.#set({ files: (extensions ?? []).map(toFile) });
    if (data) this.#show(data);
    this.#set({ ready: true });
  };

  pick = () => this.#replace(() => backend.pick(false)).catch((e) => this.#set({ error: `The project could not be opened: ${e}` }));

  createProject = (name: string) => this.#replace(() => backend.createProject(name));

  cloneProject = (url: string) => this.#replace(() => backend.cloneProject(url));

  closeProject = () =>
    this.#replace(async () => {
      await backend.closeProject();
      this.#show({ name: null, files: [], folders: [], addons: [], open: null });
      return null;
    }).catch((e) => this.#set({ error: `The project could not be closed: ${e}` }));

  async #replace(load: () => Promise<WorkspaceData | null>) {
    if (this.#state.picking) return;
    this.#set({ picking: true, error: null });
    try {
      if (!(await this.flush())) {
        this.showUnsaved("There are still unsaved changes. Resolve them first.");
        return;
      }
      const data = await load();
      if (data) this.#show(data);
    } finally {
      this.#set({ picking: false });
    }
  }

  #show(data: Pick<State, "name" | "folders" | "addons"> & Pick<WorkspaceData, "files" | "open">) {
    this.#generation++;
    this.#timers.forEach(clearTimeout);
    this.#timers.clear();
    const first = data.open ?? (data.files.find((f) => !isDisabled(f.path) && f.readable) ?? data.files[0])?.path ?? null;
    this.#set({
      session: this.#generation,
      name: data.name,
      files: [...data.files.map(toFile), ...this.#state.files.filter((file) => isExtension(file.path))],
      folders: data.folders,
      addons: data.addons,
      tabs: first ? [first] : [],
      active: first,
      target: null,
      error: null,
    });
  }

  showUnsaved(error: string) {
    const file = this.#state.files.find(isDirty);
    if (file) this.open(file.path);
    this.#set({ error });
  }

  open = (path: string, line?: number) => {
    const { tabs } = this.#state;
    this.#set({ tabs: tabs.includes(path) ? tabs : [...tabs, path], active: path, target: line ? { path, line } : null });
  };

  close = (path: string) => {
    this.save(path);
    this.#set(closeTabs(this.#state, (tab) => tab === path));
  };

  edit = (path: string, content: string) => {
    const file = this.#file(path);
    if (!file || !file.readable || file.content === content) return;
    this.#patch(path, { content });
    this.#schedule(path);
  };

  #schedule(path: string) {
    clearTimeout(this.#timers.get(path));
    this.#timers.set(path, setTimeout(() => this.save(path), SAVE_DELAY));
  }

  save = (path: string, force = false): Promise<void> => {
    clearTimeout(this.#timers.get(path));
    this.#timers.delete(path);
    const running = this.#running.get(path);
    if (running) return running.then(() => this.save(path, force));
    const file = this.#file(path);
    if (!file || !file.readable || (!force && (!isDirty(file) || isBlocked(file)))) return Promise.resolve();
    const run = this.#write(path, force).finally(() => this.#running.delete(path));
    this.#running.set(path, run);
    return run;
  };

  async #write(path: string, force: boolean) {
    for (let file = this.#file(path); file && (force || isDirty(file)); file = this.#file(path)) {
      const { content, saved } = file;
      try {
        await backend.write(path, content, force ? null : saved);
      } catch (e) {
        this.#patch(path, { problem: String(e) });
        return;
      }
      force = false;
      this.#patch(path, { saved: content, problem: null });
    }
  }

  flush = async () => {
    await Promise.all(this.#state.files.filter(isDirty).map((file) => this.save(file.path)));
    return !this.#state.files.some(isDirty);
  };

  discard = async (path: string) => {
    const file = this.#file(path);
    if (!file) return;
    this.#patch(path, { content: file.saved, problem: null });
    await this.#refreshing;
    await this.refresh();
  };

  refresh = () => {
    if (!this.#state.ready || this.#state.picking) return Promise.resolve();
    this.#refreshing ??= this.#reload().finally(() => (this.#refreshing = null));
    return this.#refreshing;
  };

  async #reload() {
    const before = new Map(this.#state.files.map((file) => [file.path, file.saved]));
    const busy = new Set(this.#running.keys());
    const generation = this.#generation;
    const folderChanges = this.#folderChanges;
    const moves = this.#moves;
    try {
      const [data, extensions] = await Promise.all([this.#state.name === null ? null : backend.reload(), backend.extensions()]);
      if (generation !== this.#generation || moves !== this.#moves || this.#state.picking) return;
      this.#merge([...(data?.files ?? []), ...extensions], before, busy);
      this.#set({ error: null, ...(data && { addons: data.addons }), ...(data && folderChanges === this.#folderChanges && { folders: data.folders }) });
    } catch (e) {
      if (generation === this.#generation) this.#set({ error: `The folder could not be read: ${e}` });
    }
  }

  #merge(disk: FileEntry[], before: Map<string, string>, busy: Set<string>) {
    const found = new Map(disk.map((file) => [file.path, file]));
    const files: ScriptFile[] = [];
    const retry: string[] = [];

    for (const file of this.#state.files) {
      const { path } = file;
      const now = found.get(path);
      found.delete(path);
      if (busy.has(path) || this.#running.has(path) || before.get(path) !== file.saved) files.push(file);
      else if (!now) {
        if (isDirty(file)) files.push({ ...file, problem: "missing" });
      } else if (now.content === file.saved && now.readable === file.readable) {
        if (file.problem) retry.push(path);
        files.push(file.problem ? { ...file, problem: null } : file);
      } else if (isDirty(file) && now.content !== file.content) files.push({ ...file, problem: "conflict" });
      else files.push(toFile(now));
    }
    files.push(...[...found.values()].map(toFile));

    const paths = new Set(files.map((file) => file.path));
    this.#set({ files: files.sort(byPath), ...closeTabs(this.#state, (path) => !paths.has(path)) });
    retry.forEach((path) => this.#schedule(path));
  }

  create = async (input: string) => {
    const path = input.trim().replaceAll("\\", "/").replace(/(\.sk)?$/i, ".sk");
    return this.#create(path, "");
  };

  createExtension = async (name: string, addon: string | null) => {
    const file = name.trim().toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "");
    if (!file) throw "Give the extension a name.";
    return this.#create(`${EXT}${file}.json`, template(name.trim(), addon));
  };

  showFolder = (extension: boolean) => backend.showFolder(extension);

  async #create(path: string, content: string) {
    await backend.create(path, content);
    const others = this.#state.files.filter((file) => file.path !== path);
    this.#set({ files: [...others, toFile({ path, content, readable: true })].sort(byPath) });
    this.open(path);
    return path;
  }

  replaceAll = (pattern: RegExp, text: string) => {
    const before = new Map<string, { old: string; now: string }>();
    for (const { path, content, readable } of this.#state.files) {
      if (!readable || isExtension(path)) continue;
      const now = content.replace(pattern, () => text);
      if (now === content) continue;
      before.set(path, { old: content, now });
      this.edit(path, now);
    }
    return () => {
      let skipped = 0;
      for (const [path, { old, now }] of before) {
        if (this.#file(path)?.content === now) this.edit(path, old);
        else skipped++;
      }
      return skipped;
    };
  };

  async #settle(path: string, folder: boolean) {
    const inside = this.#state.files.filter((file) => file.path === path || (folder && file.path.startsWith(`${path}/`)));
    await Promise.all(inside.map((file) => this.save(file.path)));
    return inside.every((file) => !isDirty(this.#file(file.path) ?? file));
  }

  rename = async (from: string, to: string, folder: boolean) => {
    if (from === to) return;
    if (!(await this.#settle(from, folder))) throw "Save the changes in it first.";
    this.#moves++;
    await backend.rename(from, to, folder);
    this.#moves++;
    const moved = (path: string) => (path === from ? to : folder && path.startsWith(`${from}/`) ? to + path.slice(from.length) : path);
    const { files, folders, tabs, active } = this.#state;
    this.#set({
      files: files.map((file) => (moved(file.path) === file.path ? file : { ...file, path: moved(file.path), problem: null })).sort(byPath),
      folders: folders.map(moved),
      tabs: tabs.map(moved),
      active: active && moved(active),
      target: null,
    });
    this.#state.files.filter((file) => isDirty(file) && !isBlocked(file)).forEach((file) => this.#schedule(file.path));
    this.refresh();
  };

  remove = async (path: string, folder: boolean) => {
    await this.#settle(path, folder);
    this.#moves++;
    await backend.remove(path, folder);
    this.#moves++;
    const gone = (other: string) => other === path || (folder && other.startsWith(`${path}/`));
    this.#timers.forEach((timer, other) => gone(other) && clearTimeout(timer));
    this.#set({
      files: this.#state.files.filter((file) => !gone(file.path)),
      folders: this.#state.folders.filter((other) => !gone(other)),
      ...closeTabs(this.#state, gone),
    });
  };

  createFolder = async (input: string) => {
    const path = input.trim().replaceAll("\\", "/").replace(/\/+$/, "");
    await backend.createFolder(path);
    this.#folderChanges++;
    this.#set({ folders: [...this.#state.folders, path] });
    return path;
  };
}

export const workspace = new Workspace();

export const useWorkspace = () => useSyncExternalStore(workspace.subscribe, workspace.get);
