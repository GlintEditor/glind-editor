import type { ReactNode } from "react";
import { Copy, Minus, Square, X } from "lucide-react";
import { appWindow } from "../lib/window";

export default function TitleBar({ maximized, children }: { maximized: boolean; children: ReactNode }) {
  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex">
      <div className="flex min-w-0 flex-1 justify-center px-11.5">{children}</div>
      <div className="notch notch-l notch-edge-r h-12 flex-none gap-0.5 px-2.5">
        <button className="icon-btn" aria-label="Minimize" onClick={() => appWindow?.minimize()}>
          <Minus size={18} />
        </button>
        <button className="icon-btn" aria-label={maximized ? "Restore" : "Maximize"} onClick={() => appWindow?.toggleMaximize()}>
          {maximized ? <Copy size={14} className="-scale-x-100" /> : <Square size={14} />}
        </button>
        <button className="icon-btn hover:bg-[#d9483b] hover:text-[#fff]" aria-label="Close" onClick={() => appWindow?.close()}>
          <X size={18} />
        </button>
      </div>
    </header>
  );
}
