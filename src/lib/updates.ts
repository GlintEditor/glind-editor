import { useSyncExternalStore } from "react";
import { backend, type Completion, type Release } from "./backend";
import { confirm } from "./confirm";
import { workspace } from "./workspace";

const EVERY = 30 * 60 * 1000;
const AGAIN = 10 * 60 * 1000;

type State = {
  commit: string | null;
  files: Completion["files"];
  latest: string | null;
  loading: boolean;
  release: Release | null;
  installing: number | null;
  version: string;
  checking: boolean;
  checked: boolean;
  error: string | null;
};

let state: State = { commit: null, files: [], latest: null, loading: false, release: null, installing: null, version: "", checking: false, checked: false, error: null };
const listeners = new Set<() => void>();
let last = 0;
let started = false;

function set(change: Partial<State>) {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
}

async function load(commit: string) {
  if (state.loading) return;
  set({ loading: true, error: null });
  try {
    set(await backend.updates.download(commit));
  } catch (e) {
    set({ error: String(e) });
  }
  set({ loading: false });
}

async function check(loud: boolean) {
  if (state.checking || state.installing !== null) return;
  last = Date.now();
  set({ checking: true, error: null });
  const errors: string[] = [];
  const failed = (e: unknown) => {
    errors.push(String(e));
    return undefined;
  };
  const [latest, release] = await Promise.all([backend.updates.latest().catch(failed), backend.updates.release().catch(failed)]);
  set({
    checking: false,
    checked: !errors.length,
    ...(latest === undefined ? {} : { latest }),
    ...(release === undefined ? {} : { release }),
    error: loud && errors.length ? errors.join(" ") : null,
  });
  if (latest && state.commit === null) await load(latest);
}

export const updates = {
  async start() {
    if (started) return;
    started = true;
    backend.updates.version().then((version) => set({ version }), () => {});
    await backend.updates.completion().then(set, () => {});
    setInterval(() => check(false), EVERY);
    window.addEventListener("focus", () => Date.now() - last > AGAIN && check(false));
    await check(false);
  },
  check: () => check(true),
  load: () => state.latest && load(state.latest),
  async install() {
    const { release } = state;
    if (!release || state.installing !== null) return;
    const yes = await confirm({
      title: `Install version ${release.version}?`,
      text: `The app downloads the update, saves your scripts and restarts. A running test server is stopped first.${release.notes ? `\n\n${release.notes.slice(0, 600)}` : ""}`,
      action: "Install",
    });
    if (!yes) return;
    if (!(await workspace.flush())) return set({ error: "Some files could not be saved. The update was not started." });
    set({ installing: 0, error: null });
    try {
      await backend.updates.install((installing) => set({ installing }));
    } catch (e) {
      set({ error: String(e) });
    }
    set({ installing: null });
  },
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useUpdates = () => useSyncExternalStore(subscribe, () => state);
export const hasNewCompletion = ({ commit, latest }: State) => latest !== null && commit !== null && latest !== commit;
