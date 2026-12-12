import { useEffect, useState, type MouseEvent } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

export const appWindow = isTauri() ? getCurrentWindow() : null;

export function useMaximized() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!appWindow) return;
    const w = appWindow;
    const sync = async () => setMaximized(await w.isMaximized());
    sync();
    const unlisten = w.onResized(sync);
    return () => void unlisten.then((fn) => fn());
  }, []);

  return maximized;
}

const interactive = "button, input, dialog, [role=menu], select, label, a, .select-text, [role=separator], .code-view, .scroll-thin";

export function dragWindow(e: MouseEvent) {
  if (!appWindow || e.button !== 0 || (e.target as Element).closest(interactive)) return;
  e.preventDefault();
  if (e.detail === 2) appWindow.toggleMaximize();
  else if (e.detail === 1) appWindow.startDragging();
}
