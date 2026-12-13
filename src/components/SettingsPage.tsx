import { Minus, Moon, MoonStar, Pipette, Plus, Sun, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { accents, inkOn, updateSettings, useSettings, type Mode } from "../lib/settings";
import Highlight from "./Highlight";
import { hasNewCompletion, updates, useUpdates } from "../lib/updates";
import Switch from "./Switch";

const modes: { id: Mode; label: string; icon: LucideIcon }[] = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "oled", label: "OLED", icon: MoonStar },
];

const toggles = [
  { key: "lineNumbers", label: "Line numbers" },
  { key: "wordWrap", label: "Wrap long lines" },
  { key: "minimap", label: "Minimap" },
] as const;

const action = "h-8 flex-none rounded-lg bg-accent px-3 font-semibold text-ink enabled:hover:opacity-90 disabled:opacity-50";

export default function SettingsPage() {
  const settings = useSettings();
  const news = useUpdates();
  const { accent, fontSize } = settings;
  const isPreset = accents.some((a) => a.color === accent);
  const step = (by: number) => updateSettings({ fontSize: Math.min(24, Math.max(10, fontSize + by)) });

  return (
    <div className="scroll-thin mt-12 min-h-0 flex-1">
      <div className="mx-auto max-w-150 px-6 pt-4 pb-10 text-sm">
        <h1 className="text-xl font-semibold">Settings</h1>

        <h2 className="mt-7 mb-2.5 font-semibold">Mode</h2>
        <div className="inline-flex gap-1 rounded-xl bg-white/7 p-1" role="group" aria-label="Mode">
          {modes.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`relative flex h-9 items-center gap-2 rounded-lg px-3.5 ${settings.mode === id ? "text-white" : "text-white/70 hover:text-white"}`} aria-pressed={settings.mode === id} onClick={() => updateSettings({ mode: id })}>
              {settings.mode === id && <Highlight id="mode" />}
              <Icon size={18} strokeWidth={1.75} className="relative" />
              <span className="relative">{label}</span>
            </button>
          ))}
        </div>

        <h2 className="mt-7 mb-3 font-semibold">Accent color</h2>
        <div className="flex flex-wrap gap-3.5 pl-1" role="group" aria-label="Accent color">
          {accents.map((a) => (
            <motion.button
              key={a.color}
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              className={`size-9 rounded-full outline-2 outline-offset-3 focus-visible:outline-white ${accent === a.color ? "outline-white" : "outline-transparent"}`}
              style={{ background: a.color }}
              aria-label={a.name}
              title={a.name}
              aria-pressed={accent === a.color}
              onClick={() => updateSettings({ accent: a.color })}
            />
          ))}
          <label
            className={`relative grid size-9 place-items-center rounded-full outline-2 outline-offset-3 focus-within:outline-white ${isPreset ? "bg-white/10 outline-transparent hover:bg-white/16" : "outline-white"}`}
            style={isPreset ? undefined : { background: accent, color: inkOn(accent) }}
            title="Custom color"
          >
            <Pipette size={16} />
            <input className="absolute inset-0 size-full opacity-0" type="color" aria-label="Custom color" value={accent} onChange={(e) => updateSettings({ accent: e.target.value })} />
          </label>
        </div>

        <h2 className="mt-8 mb-1 font-semibold">Interface</h2>
        <label className="flex h-12 items-center justify-between">
          <span>Animations</span>
          <Switch label="Animations" checked={settings.animations} onChange={(animations) => updateSettings({ animations })} />
        </label>

        <h2 className="mt-7 mb-1 font-semibold">Editor</h2>
        <div className="divide-y divide-white/10">
          <div className="flex h-12 items-center justify-between">
            <span>Font size</span>
            <span className="-mr-2 flex items-center">
              <button className="icon-btn" aria-label="Smaller" onClick={() => step(-1)}><Minus size={16} /></button>
              <output className="w-8 text-center tabular-nums">{fontSize}</output>
              <button className="icon-btn" aria-label="Larger" onClick={() => step(1)}><Plus size={16} /></button>
            </span>
          </div>
          {toggles.map(({ key, label }) => (
            <label key={key} className="flex h-12 items-center justify-between">
              <span>{label}</span>
              <Switch label={label} checked={settings[key]} onChange={(on) => updateSettings({ [key]: on })} />
            </label>
          ))}
        </div>

        <h2 className="mt-8 mb-1 font-semibold">Updates</h2>
        <div className="divide-y divide-white/10">
          <div className="flex min-h-12 items-center justify-between gap-4 py-1.5">
            <span>Skript Editor {news.version}</span>
            {news.release ? <button className={action} disabled={news.installing !== null} onClick={updates.install}>{news.installing === null ? `Install version ${news.release.version}` : `Loading … ${news.installing} %`}</button> : <span className="text-white/65">{news.checked ? "No update found" : ""}</span>}
          </div>
          <div className="flex min-h-12 items-center justify-between gap-4 py-1.5">
            <span>Completions{news.commit && <span className="pl-2 font-code text-[13px] text-white/65">{news.commit.slice(0, 7)}</span>}</span>
            {hasNewCompletion(news) || news.loading ? <button className={action} disabled={news.loading} onClick={updates.load}>{news.loading ? "Loading …" : "Update"}</button> : <span className="text-white/65">{news.commit ? "Up to date" : "Built-in version"}</span>}
          </div>
        </div>
        {news.error && <p className="pt-2 text-xs text-danger select-text" role="alert">{news.error}</p>}
        <button className="mt-3 h-8 rounded-lg bg-white/8 px-3 hover:bg-white/14 disabled:opacity-50" disabled={news.checking} onClick={updates.check}>{news.checking ? "Checking …" : "Check for updates"}</button>
      </div>
    </div>
  );
}
