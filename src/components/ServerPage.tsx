import { useEffect, useState, type FormEvent } from "react";
import { Check, LoaderCircle, Package, Plus, X } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { AnimatePresence, motion } from "motion/react";
import { isTauri } from "@tauri-apps/api/core";
import type { ServerAddon } from "../lib/backend";
import { searchAddons, skriptVersions, type FoundAddon, type SkriptVersion } from "../lib/downloads";
import { testServer, useTestServer } from "../lib/server";

const EULA = "https://aka.ms/MinecraftEULA";
const select = "mt-1.5 h-9 w-full rounded-lg bg-pop px-2.5 text-sm ring-1 ring-white/10 disabled:opacity-50";

export default function ServerPage({ onDone }: { onDone: () => void }) {
  const server = useTestServer();
  const { config, installing } = server;
  const [versions, setVersions] = useState<SkriptVersion[]>([]);
  const [offline, setOffline] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [skript, setSkript] = useState(config?.skript ?? "");
  const [minecraft, setMinecraft] = useState(config?.minecraft ?? "");
  const [addons, setAddons] = useState<ServerAddon[]>(config?.addons ?? []);
  const [memory, setMemory] = useState(config?.memory ?? 2);
  const [eula, setEula] = useState(config !== null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<FoundAddon[] | null>(null);
  const [searchError, setSearchError] = useState(false);

  useEffect(() => {
    let current = true;
    setOffline("");
    skriptVersions().then(
      (list) => {
        if (!current) return;
        setVersions(list);
        const chosen = list.find((v) => v.number === skript) ?? list.find((v) => v.stable) ?? list[0];
        if (!chosen) return setOffline("No Skript version was found.");
        setSkript(chosen.number);
        if (!chosen.minecraft.includes(minecraft)) setMinecraft(chosen.minecraft[0]);
      },
      () => current && setOffline("The versions could not be loaded. Are you online?"),
    );
    return () => void (current = false);
  }, [attempt]);

  useEffect(() => {
    if (!minecraft) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      searchAddons(query.trim(), minecraft, abort.signal).then(
        (list) => {
          setFound(list);
          setSearchError(false);
        },
        () => {
          if (!abort.signal.aborted) setSearchError(true);
        },
      );
    }, query ? 300 : 0);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, minecraft]);

  const playable = versions.find((v) => v.number === skript)?.minecraft ?? [];
  const stopped = server.state === "stopped";
  const has = (id: string) => addons.some((addon) => addon.id === id);

  function chooseSkript(number: string) {
    setSkript(number);
    const next = versions.find((v) => v.number === number)?.minecraft ?? [];
    if (!next.includes(minecraft)) setMinecraft(next[0]);
  }

  function toggle({ id, title }: ServerAddon) {
    setAddons(has(id) ? addons.filter((addon) => addon.id !== id) : [...addons, { id, title }]);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (await testServer.setup({ skript, minecraft, addons, memory, autoUpdate: config?.autoUpdate ?? true }, eula)) onDone();
  }

  return (
    <div className="scroll-thin mt-12 min-h-0 flex-1">
      <form className="mx-auto max-w-150 px-6 pt-4 pb-10 text-sm" onSubmit={submit}>
        <h1 className="text-xl font-semibold">{config ? "Change test server" : "Set up test server"}</h1>
        <p className="mt-1 text-white/65">The server only runs on your PC. Your scripts are copied into it, your project stays untouched.</p>

        {offline && (
          <p className="mt-4 text-danger" role="alert">
            {offline} <button type="button" className="rounded-md px-1.5 font-semibold text-white hover:bg-white/12" onClick={() => setAttempt(attempt + 1)}>Try again</button>
          </p>
        )}

        <fieldset className="contents" disabled={installing}>
          <div className="mt-6 grid grid-cols-2 gap-4">
            <label className="font-semibold">
              Skript version
              <select className={select} value={skript} disabled={!versions.length} onChange={(e) => chooseSkript(e.target.value)}>
                {versions.map((v) => <option key={v.number} value={v.number}>{v.number}{v.stable ? "" : " (pre-release)"}</option>)}
              </select>
            </label>
            <label className="font-semibold">
              Minecraft version
              <select className={select} value={minecraft} disabled={!playable.length} onChange={(e) => setMinecraft(e.target.value)}>
                {playable.map((mc) => <option key={mc} value={mc}>{mc}</option>)}
              </select>
            </label>
          </div>

          <h2 className="mt-7 font-semibold">Addons</h2>
          <p className="mt-0.5 text-[13px] text-white/65">Optional. Anything else an addon needs is added automatically.</p>
          {(addons.length > 0 || server.own.length > 0) && (
            <ul className="mt-3 flex flex-wrap gap-1.5">
              <AnimatePresence initial={false}>
                {addons.map((addon) => <Chip key={addon.id} label={addon.title} onRemove={() => toggle(addon)} />)}
                {server.own.map((jar) => <Chip key={jar} label={jar} onRemove={() => testServer.removeJar(jar)} />)}
              </AnimatePresence>
            </ul>
          )}
          <div className="mt-3 flex gap-2">
            <input className="h-9 min-w-0 flex-1 rounded-lg bg-white/8 px-3 select-text placeholder:text-white/65" type="text" placeholder="Search addons and plugins on Modrinth" aria-label="Search addons and plugins" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
            <button type="button" className="h-9 flex-none rounded-lg bg-white/8 px-3.5 hover:bg-white/14" onClick={testServer.addJar}>Your own JAR</button>
          </div>
          <div className="scroll-thin mt-2 h-58 rounded-xl ring-1 ring-white/8">
            {searchError ? (
              <p className="p-3 text-danger">The search failed.</p>
            ) : found && !found.length ? (
              <p className="p-3 text-white/65">Nothing found for Minecraft {minecraft}.</p>
            ) : (
              found?.map((addon) => (
                <button key={addon.id} type="button" className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-white/7" aria-pressed={has(addon.id)} onClick={() => toggle(addon)}>
                  {addon.icon ? <img src={addon.icon} alt="" className="size-8 flex-none rounded-md" loading="lazy" /> : <Package size={22} strokeWidth={1.5} className="mx-[5px] flex-none text-function" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{addon.title}</span>
                    <span className="block truncate text-[13px] text-white/65">{addon.description}</span>
                  </span>
                  {has(addon.id) ? <Check size={18} className="flex-none text-mark" /> : <Plus size={18} className="flex-none text-white/65" />}
                </button>
              ))
            )}
          </div>

          <label className="mt-6 flex items-center justify-between gap-4 font-semibold">
            Memory
            <select className="h-9 w-32 rounded-lg bg-pop px-2.5 text-sm ring-1 ring-white/10" value={memory} onChange={(e) => setMemory(Number(e.target.value))}>
              {[1, 2, 3, 4, 6, 8, 12, 16].map((gb) => <option key={gb} value={gb}>{gb} GB</option>)}
            </select>
          </label>

          <div className="mt-6 flex items-center gap-2.5">
            <input id="eula" className="size-4 flex-none accent-accent" type="checkbox" checked={eula} onChange={(e) => setEula(e.target.checked)} />
            <label htmlFor="eula">
              I accept the{" "}
              <a className="text-mark underline underline-offset-2" href={EULA} target="_blank" rel="noreferrer" onClick={(e) => { if (isTauri()) { e.preventDefault(); openUrl(EULA); } }}>Minecraft EULA</a>
            </label>
          </div>
        </fieldset>

        {server.error && <p className="mt-4 text-danger select-text" role="alert">{server.error}</p>}
        <div className="mt-5 flex items-center gap-3">
          <button className="flex h-9 items-center gap-2 rounded-lg bg-accent px-4 font-semibold text-ink enabled:hover:opacity-90 disabled:opacity-50" disabled={installing || !stopped || !eula || !playable.includes(minecraft)}>
            {installing && <LoaderCircle size={16} className="animate-spin" />}
            {config ? "Save" : "Set up"}
          </button>
          <span className="text-white/65" role="status">{installing ? server.progress : !stopped ? "Stop the server first." : ""}</span>
        </div>
      </form>
    </div>
  );
}

function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <motion.li layout initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} className="flex h-7 max-w-full items-center gap-1 rounded-lg bg-mark/20 pr-1 pl-2.5 text-[13px]">
      <span className="truncate">{label}</span>
      <button type="button" className="grid size-5 flex-none place-items-center rounded-md hover:bg-white/12" aria-label={`Remove ${label}`} onClick={onRemove}><X size={14} /></button>
    </motion.li>
  );
}
