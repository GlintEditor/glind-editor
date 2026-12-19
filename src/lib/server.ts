import { useSyncExternalStore } from "react";
import { backend, isExtension, type ServerConfig, type ServerLine, type ServerState } from "./backend";
import { ProblemReader, type Problems } from "./problems";
import { workspace, type ScriptFile } from "./workspace";

type State = {
  loaded: boolean;
  config: ServerConfig | null;
  own: string[];
  state: ServerState;
  port: number;
  log: ServerLine[];
  console: boolean;
  installing: boolean;
  progress: string;
  error: string;
  problems: Problems;
};

const MAX_LOG = 2000;
const SYNC_DELAY = 1000;
const empty: State = { loaded: false, config: null, own: [], state: "stopped", port: 0, log: [], console: false, installing: false, progress: "", error: "", problems: new Map() };

const saved = (files: ScriptFile[]) => new Map(files.filter((file) => !isExtension(file.path)).map((file) => [file.path, file.saved]));

class TestServer {
  #state = empty;
  #listeners = new Set<() => void>();
  #session = 0;
  #files: ScriptFile[] = [];
  #saved = new Map<string, string>();
  #reader = new ProblemReader();
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    backend.server.listen({
      state: (state, port) => this.#set({ state, port }),
      log: (lines) => {
        if (this.#state.state !== "stopped") this.#append(lines);
      },
      progress: (progress) => this.#set({ progress }),
    });
    workspace.subscribe(this.#watch);
  }

  get = () => this.#state;

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  #set(change: Partial<State>) {
    this.#state = { ...this.#state, ...change };
    this.#listeners.forEach((listener) => listener());
  }

  #append(lines: ServerLine[]) {
    const last = this.#state.log.at(-1)?.id ?? -1;
    const fresh = lines.filter((line) => line.id > last);
    this.#set({ log: [...this.#state.log, ...fresh].slice(-MAX_LOG), problems: this.#reader.read(fresh.map((line) => line.text), this.#state.problems) });
  }

  #watch = () => {
    const { session, name, files } = workspace.get();
    if (session !== this.#session) {
      this.#session = session;
      this.#files = files;
      this.#saved = saved(files);
      clearTimeout(this.#timer);
      this.#set(empty);
      if (name !== null) this.load();
      return;
    }
    if (files === this.#files) return;
    this.#files = files;
    const now = saved(files);
    const changed = [...new Set([...now.keys(), ...this.#saved.keys()])].filter((path) => now.get(path) !== this.#saved.get(path));
    if (!changed.length) return;
    this.#saved = now;
    if (changed.some((path) => this.#state.problems.has(path))) this.#set({ problems: new Map([...this.#state.problems].filter(([path]) => !changed.includes(path))) });
    if (!this.#state.config?.autoUpdate || !this.active) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(this.sync, SYNC_DELAY);
  };

  get active() {
    return this.#state.state === "starting" || this.#state.state === "running";
  }

  load = async () => {
    const session = this.#session;
    try {
      const { config, own, state, port, log } = await backend.server.info();
      if (session === this.#session) this.#set({ config, own, state, port, log, loaded: true });
    } catch (e) {
      if (session === this.#session) this.#set({ error: String(e), loaded: true });
    }
  };

  async #run(work: () => Promise<void>) {
    const session = this.#session;
    this.#set({ error: "" });
    try {
      await work();
      return true;
    } catch (e) {
      if (session === this.#session) this.#set({ error: String(e) });
      return false;
    }
  }

  setup = async (config: ServerConfig, eula: boolean) => {
    if (this.#state.installing) return false;
    const session = this.#session;
    this.#set({ installing: true, progress: "" });
    const done = await this.#run(() => backend.server.setup(config, eula));
    if (session !== this.#session) return false;
    this.#set({ installing: false });
    if (done) await this.load();
    return done;
  };

  start = () =>
    this.#run(async () => {
      if (!(await workspace.flush())) throw "Some files could not be saved.";
      this.#reader = new ProblemReader();
      this.#set({ log: [], console: true, problems: new Map() });
      await backend.server.start();
    });

  stop = () => this.#run(backend.server.stop);

  sync = () => this.#run(backend.server.sync);

  update = () =>
    this.#run(async () => {
      if (!(await workspace.flush())) throw "Some files could not be saved.";
      await backend.server.sync();
    });

  command = (line: string) => this.#run(() => backend.server.command(line));

  setAutoUpdate = (on: boolean) =>
    this.#run(async () => {
      await backend.server.autoUpdate(on);
      const { config } = this.#state;
      if (config) this.#set({ config: { ...config, autoUpdate: on } });
      if (on && this.active) await backend.server.sync();
    });

  addJar = () =>
    this.#run(async () => {
      const own = await backend.server.addJar();
      if (own) this.#set({ own });
    });

  removeJar = (name: string) => this.#run(async () => this.#set({ own: await backend.server.removeJar(name) }));

  showConsole = (console: boolean) => this.#set({ console });
}

export const testServer = new TestServer();

export const useTestServer = () => useSyncExternalStore(testServer.subscribe, testServer.get);
