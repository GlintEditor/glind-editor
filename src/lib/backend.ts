import { getVersion } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { demoAddons, demoCompletion, demoExtensions, demoFiles } from "./demo";

export type FileEntry = { path: string; content: string; readable: boolean };
export type Addon = { name: string; version: string };
export type WorkspaceData = { name: string; files: FileEntry[]; folders: string[]; addons: Addon[]; open: string | null };

export type GitChange = { path: string; kind: "new" | "changed" | "deleted" | "conflict" };
export type GitStatus = {
  branch: string;
  remote: string | null;
  commits: boolean;
  published: boolean;
  ahead: number;
  behind: number;
  identity: boolean;
  changes: GitChange[];
};

export type GitCommit = { id: string; message: string; author: string; time: number };

type Git = {
  status(): Promise<GitStatus | null>;
  init(): Promise<void>;
  identity(name: string, email: string): Promise<void>;
  remote(url: string): Promise<void>;
  commit(paths: string[], message: string): Promise<void>;
  push(): Promise<void>;
  pull(): Promise<void>;
  log(): Promise<GitCommit[]>;
  files(id: string): Promise<GitChange[]>;
  content(id: string, path: string): Promise<string | null>;
  restore(id: string, path: string | null): Promise<void>;
};

export type ServerAddon = { id: string; title: string };
export type ServerConfig = { skript: string; minecraft: string; addons: ServerAddon[]; memory: number; autoUpdate: boolean };
export type ServerState = "stopped" | "starting" | "running" | "stopping";
export type ServerLine = { id: number; text: string };
type ServerInfo = { config: ServerConfig | null; own: string[]; state: ServerState; port: number; log: ServerLine[] };
type ServerEvents = {
  state: (state: ServerState, port: number) => void;
  log: (lines: ServerLine[]) => void;
  progress: (text: string) => void;
};

type Server = {
  listen(events: ServerEvents): void;
  info(): Promise<ServerInfo>;
  setup(config: ServerConfig, eula: boolean): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  sync(): Promise<void>;
  command(line: string): Promise<void>;
  autoUpdate(on: boolean): Promise<void>;
  addJar(): Promise<string[] | null>;
  removeJar(name: string): Promise<string[]>;
};

export type Completion = { commit: string | null; files: { path: string; content: string }[] };
export type Release = { version: string; notes: string };

type Updates = {
  completion(): Promise<Completion>;
  latest(): Promise<string | null>;
  download(commit: string): Promise<Completion>;
  version(): Promise<string>;
  release(): Promise<Release | null>;
  install(progress: (percent: number) => void): Promise<void>;
};

export const EXT = "ext:";
export const isExtension = (path: string) => path.startsWith(EXT);

type Backend = {
  restore(): Promise<WorkspaceData | null>;
  pick(single: boolean): Promise<WorkspaceData | null>;
  createProject(name: string): Promise<WorkspaceData | null>;
  cloneProject(url: string): Promise<WorkspaceData | null>;
  closeProject(): Promise<void>;
  reload(): Promise<WorkspaceData>;
  extensions(): Promise<FileEntry[]>;
  write(path: string, content: string, expected: string | null): Promise<void>;
  create(path: string, content: string): Promise<void>;
  createFolder(path: string): Promise<void>;
  rename(from: string, to: string, folder: boolean): Promise<void>;
  remove(path: string, folder: boolean): Promise<void>;
  showFolder(extension: boolean): Promise<void>;
  git: Git;
  server: Server;
  updates: Updates;
};

const target = (path: string) => ({ extension: isExtension(path), path: isExtension(path) ? path.slice(EXT.length) : path });

const native: Backend = {
  restore: () => invoke("restore_workspace"),
  pick: (single) => invoke("pick_workspace", { single }),
  createProject: (name) => invoke("create_project", { name }),
  cloneProject: (url) => invoke("clone_project", { url }),
  closeProject: () => invoke("close_project"),
  reload: () => invoke("reload_workspace"),
  extensions: async () => (await invoke<FileEntry[]>("list_extensions")).map((f) => ({ ...f, path: EXT + f.path })),
  write: (path, content, expected) => invoke("write_file", { ...target(path), content, expected }),
  create: (path, content) => invoke("create_file", { ...target(path), content }),
  createFolder: (path) => invoke("create_folder", { path }),
  rename: (from, to, folder) => invoke("rename_path", { from, to, folder }),
  remove: (path, folder) => invoke("remove_path", { ...target(path), folder }),
  showFolder: (extension) => invoke("show_folder", { extension }),
  git: {
    status: () => invoke("git_status"),
    init: () => invoke("git_init"),
    identity: (name, email) => invoke("git_identity", { name, email }),
    remote: (url) => invoke("git_remote", { url }),
    commit: (paths, message) => invoke("git_commit", { paths, message }),
    push: () => invoke("git_push"),
    pull: () => invoke("git_pull"),
    log: () => invoke("git_log"),
    files: (id) => invoke("git_commit_files", { id }),
    content: (id, path) => invoke("git_content", { id, path }),
    restore: (id, path) => invoke("git_restore", { id, path }),
  },
  server: {
    listen: (events) => {
      listen<{ state: ServerState; port: number }>("server-state", ({ payload }) => events.state(payload.state, payload.port));
      listen<ServerLine[]>("server-log", ({ payload }) => events.log(payload));
      listen<string>("server-progress", ({ payload }) => events.progress(payload));
    },
    info: () => invoke("server_info"),
    setup: (config, eula) => invoke("server_setup", { config, eula }),
    start: () => invoke("server_start"),
    stop: () => invoke("server_stop"),
    sync: () => invoke("server_sync"),
    command: (line) => invoke("server_command", { line }),
    autoUpdate: (on) => invoke("server_auto_update", { on }),
    addJar: () => invoke("server_add_jar"),
    removeJar: (name) => invoke("server_remove_jar", { name }),
  },
  updates: {
    completion: () => invoke("completion_load"),
    latest: () => invoke("completion_latest"),
    download: (commit) => invoke("completion_download", { commit }),
    version: getVersion,
    release: () => invoke("release_check"),
    install: async (progress) => {
      const stop = await listen<number>("release-progress", ({ payload }) => progress(payload));
      await invoke("release_install").finally(stop);
    },
  },
};

const demoUpdates: Updates = {
  completion: async () => demoCompletion(1),
  latest: async () => demoCompletion(2).commit,
  download: async () => {
    await new Promise((done) => setTimeout(done, 700));
    return demoCompletion(2);
  },
  version: async () => "0.1.0",
  release: async () => ({ version: "0.2.0", notes: "Example of an update." }),
  install: async (progress) => {
    for (let percent = 0; percent <= 100; percent += 10) {
      progress(percent);
      await new Promise((done) => setTimeout(done, 80));
    }
  },
};

function demo(): Backend {
  const disk = new Map([...demoFiles, ...demoExtensions].map((f) => [f.path, f.content]));
  const folders = new Set<string>();
  const list = (extension: boolean) => [...disk].filter(([path]) => isExtension(path) === extension).map(([path, content]) => ({ path, content, readable: true }));
  const data = async (): Promise<WorkspaceData> => ({ name: "Example server", files: list(false), folders: [...folders], addons: demoAddons, open: null });
  return {
    restore: data,
    pick: data,
    createProject: async (name) => {
      if (/[\\/:*?"<>|]/.test(name)) throw "This project name is not allowed.";
      list(false).forEach((file) => disk.delete(file.path));
      folders.clear();
      return { ...(await data()), name: name.trim() };
    },
    cloneProject: async (url) => {
      await new Promise((done) => setTimeout(done, 1500));
      if (!/^https?:\/\/[^/]+\/./.test(url)) throw "This is not a Git address. Example: https://github.com/name/project.git";
      return data();
    },
    closeProject: async () => {},
    reload: data,
    extensions: async () => list(true),
    write: async (path, content, expected) => {
      if (expected !== null && !disk.has(path)) throw "missing";
      if (expected !== null && disk.get(path) !== expected) throw "conflict";
      disk.set(path, content);
    },
    create: async (path, content) => {
      if (disk.has(path)) throw "A file with this name already exists.";
      disk.set(path, content);
    },
    createFolder: async (path) => {
      if (folders.has(path) || [...disk.keys()].some((file) => file.startsWith(`${path}/`))) throw "A folder or file with this name already exists.";
      folders.add(path);
    },
    rename: async (from, to, folder) => {
      if (disk.has(to) || folders.has(to)) throw "A folder or file with this name already exists.";
      const moved = (path: string) => (path === from ? to : folder && path.startsWith(`${from}/`) ? to + path.slice(from.length) : path);
      for (const [path, content] of [...disk]) {
        disk.delete(path);
        disk.set(moved(path), content);
      }
      for (const path of [...folders]) {
        folders.delete(path);
        folders.add(moved(path));
      }
    },
    remove: async (path, folder) => {
      const gone = (other: string) => other === path || (folder && other.startsWith(`${path}/`));
      [...disk.keys()].filter(gone).forEach((other) => disk.delete(other));
      [...folders].filter(gone).forEach((other) => folders.delete(other));
    },
    showFolder: async () => {},
    updates: demoUpdates,
    git: demoGit(() => list(false), (path, content) => void (content === undefined ? disk.delete(path) : disk.set(path, content))),
    server: demoServer(),
  };
}

function demoGit(files: () => FileEntry[], write: (path: string, content: string | undefined) => void): Git {
  let status: Omit<GitStatus, "changes"> | null = null;
  const committed = new Map<string, string>();
  const history: { commit: GitCommit; files: Map<string, string> }[] = [];
  const at = (id: string) => {
    if (id === "HEAD") return committed;
    const index = history.findIndex(({ commit }) => commit.id === id.replace("^", ""));
    return history[id.endsWith("^") ? index + 1 : index]?.files ?? new Map<string, string>();
  };
  const compare = (old: Map<string, string>, now: Map<string, string>): GitChange[] =>
    [...new Set([...now.keys(), ...old.keys()])]
      .filter((path) => now.get(path) !== old.get(path))
      .map((path) => ({ path, kind: !now.has(path) ? "deleted" : old.has(path) ? "changed" : "new" }));
  return {
    status: async () => {
      if (!status) return null;
      const now = new Map(files().map((file) => [file.path, file.content]));
      return { ...status, changes: compare(committed, now) };
    },
    init: async () => void (status = { branch: "main", remote: null, commits: false, published: false, ahead: 0, behind: 0, identity: false }),
    identity: async () => void (status!.identity = true),
    remote: async (url) => {
      if (!url.includes("://")) throw "This is not a Git address. Example: https://github.com/name/project.git";
      status!.remote = "origin";
    },
    commit: async (paths, message) => {
      const now = new Map(files().map((file) => [file.path, file.content]));
      for (const path of paths) {
        if (now.has(path)) committed.set(path, now.get(path)!);
        else committed.delete(path);
      }
      const id = (history.length + 1).toString(16).padStart(7, "a");
      history.unshift({ commit: { id, message, author: "Test", time: Date.now() / 1000 }, files: new Map(committed) });
      status!.commits = true;
      if (status!.published) status!.ahead++;
    },
    push: async () => {
      status!.published = true;
      status!.ahead = 0;
    },
    pull: async () => {},
    log: async () => history.map(({ commit }) => commit),
    files: async (id) => compare(at(`${id}^`), at(id)),
    content: async (id, path) => at(id).get(path) ?? null,
    restore: async (id, path) => {
      const old = at(id);
      if (path) return write(path, old.get(path));
      const now = new Map(files().map((file) => [file.path, file.content]));
      if (compare(committed, now).length) throw "Commit your changes first so nothing gets lost.";
      for (const { path } of compare(old, now)) write(path, old.get(path));
    },
  };
}

function demoServer(): Server {
  let events: ServerEvents;
  let config: ServerConfig | null = null;
  let state: ServerState = "stopped";
  let own: string[] = [];
  let id = 0;
  const log: ServerLine[] = [];
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const say = (text: string, level = "INFO") => {
    const line = { id: id++, text: `[12:00:00 ${level}]: ${text}` };
    log.push(line);
    events.log([line]);
  };
  const go = (next: ServerState) => events.state((state = next), 25565);
  return {
    listen: (handlers) => void (events = handlers),
    info: async () => ({ config, own, state, port: 25565, log: [...log] }),
    setup: async (next) => {
      for (const step of ["Downloading Paper …", "Downloading Skript …"]) {
        events.progress(step);
        await wait(400);
      }
      config = next;
    },
    start: async () => {
      log.length = 0;
      go("starting");
      say(`Starting minecraft server version ${config!.minecraft}`);
      setTimeout(() => {
        say("[Skript] Line 13: (welcome.sk)", "ERROR");
        say("    Can't understand this condition/effect: example", "ERROR");
        say("Can't keep up!", "WARN");
        say('Done (1.0s)! For help, type "help"');
        go("running");
      }, 600);
    },
    stop: async () => {
      go("stopping");
      say("Stopping server");
      setTimeout(() => go("stopped"), 400);
    },
    sync: async () => say("[Skript] Reloading scripts"),
    command: async (line) => say(line),
    autoUpdate: async (on) => void (config = { ...config!, autoUpdate: on }),
    addJar: async () => (own = [...new Set([...own, "Example.jar"])]),
    removeJar: async (name) => (own = own.filter((jar) => jar !== name)),
  };
}

export const backend = isTauri() ? native : demo();
