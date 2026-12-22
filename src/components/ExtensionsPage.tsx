import { useState, type FormEvent } from "react";
import { FolderSearch, Plus, Puzzle, Trash2 } from "lucide-react";
import { AnimatePresence } from "motion/react";
import type { Addon } from "../lib/backend";
import { confirm } from "../lib/confirm";
import { isEnabled, sameName, type Extension } from "../lib/extensions";
import { updateSettings, useSettings } from "../lib/settings";
import { workspace } from "../lib/workspace";
import Collapse from "./Collapse";
import { Tool } from "./Panel";
import Switch from "./Switch";

function info(extension: Extension, addons: Addon[]) {
  if (extension.error) return extension.error;
  const addon = extension.addon && addons.find((a) => sameName(a.name, extension.addon!));
  if (addon) return `Addon ${addon.version}`.trim();
  if (extension.addon) return `${extension.addon} is not installed`;
  return extension.description || "Your own extension";
}

export default function ExtensionsPage({ extensions, community, enabled, addons, onOpen }: { extensions: Extension[]; community: Extension[]; enabled: Extension[]; addons: Addon[]; onOpen: (path: string) => void }) {
  const settings = useSettings();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const without = addons.filter((addon) => ![...extensions, ...community].some((e) => e.addon && sameName(e.addon, addon.name)));

  async function create(name: string, addon: string | null) {
    try {
      onOpen(await workspace.createExtension(name, addon));
    } catch (message) {
      setError(String(message));
    }
  }

  async function remove({ path, name }: Extension) {
    const yes = await confirm({ title: `Delete “${name}”?`, text: "The extension is moved to the recycle bin.", action: "Delete", danger: true });
    if (yes) await workspace.remove(path, false).catch((e) => setError(String(e)));
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (name.trim()) create(name, null);
  }

  return (
    <div className="scroll-thin mt-12 min-h-0 flex-1">
      <div className="mx-auto max-w-150 px-6 pt-4 pb-10 text-sm">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold">Extensions</h1>
          <button className="flex h-8 items-center gap-2 rounded-lg px-2.5 text-white/65 hover:bg-white/7 hover:text-white" onClick={() => workspace.showFolder(true).catch((e) => setError(String(e)))}>
            <FolderSearch size={18} strokeWidth={1.75} />
            Show folder
          </button>
        </div>
        <p className="mt-1 text-white/65">Teach the editor your own syntax and suggestions.</p>

        <form className="mt-5 flex gap-2" onSubmit={submit}>
          <input className="h-9 min-w-0 flex-1 rounded-lg bg-white/8 px-3 select-text placeholder:text-white/65" type="text" placeholder="Name of the new extension" aria-label="Name of the new extension" spellCheck={false} value={name} onChange={(e) => { setName(e.target.value); setError(""); }} />
          <button className="h-9 flex-none rounded-lg bg-accent px-3.5 font-semibold text-ink hover:opacity-90 disabled:opacity-50" disabled={!name.trim()}>Create</button>
        </form>
        <AnimatePresence initial={false}>
          {error && <Collapse key="error"><p className="pt-2 text-xs text-danger select-text" role="alert">{error}</p></Collapse>}
        </AnimatePresence>

        <div className="mt-5">
          <AnimatePresence initial={false}>
            {extensions.map((extension) => (
              <Collapse key={extension.path} className="-mx-3">
                <div className="flex items-center gap-3 rounded-xl pr-3 hover:bg-white/7">
                  <button className="flex min-w-0 flex-1 items-center gap-3.5 rounded-xl py-2.5 pl-3 text-left" title={extension.error ?? "Edit"} onClick={() => onOpen(extension.path)}>
                    <Puzzle size={22} strokeWidth={1.5} className={`flex-none ${extension.error ? "text-danger" : "text-function"}`} />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{extension.name}</span>
                      <span className={`block truncate text-[13px] ${extension.error ? "text-danger" : "text-white/65"}`}>{info(extension, addons)}</span>
                    </span>
                  </button>
                  <Tool icon={Trash2} label={`Delete ${extension.name}`} onClick={() => remove(extension)} />
                  {!extension.error && (
                    <Switch
                      label={`Use ${extension.name}`}
                      checked={isEnabled(extension, settings.extensions, addons)}
                      onChange={(on) => updateSettings({ extensions: { ...settings.extensions, [extension.path]: on } })}
                    />
                  )}
                </div>
              </Collapse>
            ))}
          </AnimatePresence>
          {!extensions.length && <p className="text-white/65">You don't have any extensions yet.</p>}
        </div>

        {community.length > 0 && (
          <>
            <h2 className="mt-7 mb-1 font-semibold">From the shared repository</h2>
            {community.map((extension) => (
              <div key={extension.path} className="flex min-h-11 items-center gap-3 py-1">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{extension.name} <span className="text-white/65">{extension.version}</span></span>
                  {(extension.error || extension.description) && <span className={`block truncate text-[13px] ${extension.error ? "text-danger" : "text-white/65"}`} title={extension.error ?? undefined}>{extension.error ?? extension.description}</span>}
                </span>
                {!extension.error && <Switch label={`Use ${extension.name}`} checked={enabled.includes(extension)} onChange={(on) => updateSettings({ extensions: { ...settings.extensions, [extension.path]: on } })} />}
              </div>
            ))}
          </>
        )}

        {without.length > 0 && (
          <>
            <h2 className="mt-7 mb-1 font-semibold">Addons on your server without an extension</h2>
            {without.map((addon) => (
              <button key={addon.name} className="-mx-3 flex w-[calc(100%+1.5rem)] items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-white/7" title={`Create an extension for ${addon.name}`} onClick={() => create(addon.name, addon.name)}>
                <span className="min-w-0 flex-1 truncate">{addon.name} <span className="text-white/65">{addon.version}</span></span>
                <Plus size={18} className="flex-none text-white/65" />
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
