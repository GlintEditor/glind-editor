import { useSyncExternalStore } from "react";
import { MotionGlobalConfig } from "motion/react";

export type Mode = "light" | "dark" | "oled";

export const accents = [
  { name: "Blue", color: "#4c8dff" },
  { name: "Teal", color: "#2bb8a9" },
  { name: "Green", color: "#4cb963" },
  { name: "Yellow", color: "#e9b949" },
  { name: "Orange", color: "#f0803c" },
  { name: "Red", color: "#e5534b" },
  { name: "Pink", color: "#e0609f" },
  { name: "Purple", color: "#9271f0" },
];

const defaults = {
  mode: "dark" as Mode,
  accent: accents[0].color,
  fontSize: 15,
  minimap: false,
  wordWrap: false,
  lineNumbers: true,
  outline: true,
  animations: true,
  extensions: {} as Record<string, boolean>,
};

const KEY = "settings";

function load(): typeof defaults {
  try {
    const s = { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
    if (!/^#[0-9a-f]{6}$/i.test(s.accent)) s.accent = defaults.accent;
    if (!["light", "dark", "oled"].includes(s.mode)) s.mode = defaults.mode;
    if (typeof s.extensions !== "object" || !s.extensions) s.extensions = {};
    return s;
  } catch {
    return { ...defaults };
  }
}

export type Settings = typeof defaults;

let settings = load();
MotionGlobalConfig.skipAnimations = !settings.animations;
const listeners = new Set<() => void>();

export function updateSettings(change: Partial<Settings>) {
  settings = { ...settings, ...change };
  MotionGlobalConfig.skipAnimations = !settings.animations;
  localStorage.setItem(KEY, JSON.stringify(settings));
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useSettings = () => useSyncExternalStore(subscribe, () => settings);

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export const inkOn = (hex: string) => (luminance(hex) > 0.2 ? "#101012" : "#ffffff");

function asText(hex: string, light: boolean) {
  let color = hex;
  while (light ? luminance(color) > 0.17 : luminance(color) < 0.22)
    color = "#" + channels(color).map((v) => (light ? Math.floor(v * 0.92) : Math.ceil(v + (255 - v) * 0.12)).toString(16).padStart(2, "0")).join("");
  return color;
}

export const accentText = ({ accent, mode }: Settings) => asText(accent, mode === "light");
