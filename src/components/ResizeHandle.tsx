import { useState } from "react";

const KEY = "sidebar-width";
const STANDARD = 260;
const limit = (width: number) => Math.min(420, Math.max(190, width));

export function useSidebarWidth() {
  const [width, setWidth] = useState(() => limit(Number(localStorage.getItem(KEY)) || STANDARD));
  const change = (width: number) => {
    setWidth(limit(width));
    localStorage.setItem(KEY, String(limit(width)));
  };
  return [width, change] as const;
}

export default function ResizeHandle({ width, onChange }: { width: number; onChange: (width: number) => void }) {
  return (
    <div
      className="absolute inset-y-4 -right-1 w-2 cursor-col-resize rounded-full after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 after:rounded-full hover:after:bg-mark focus-visible:after:bg-mark"
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label="Sidebar width"
      aria-valuenow={width}
      onDoubleClick={() => onChange(STANDARD)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onChange(width - 10);
        if (e.key === "ArrowRight") onChange(width + 10);
      }}
      onPointerDown={(e) => {
        const handle = e.currentTarget;
        const start = e.clientX;
        handle.setPointerCapture(e.pointerId);
        handle.onpointermove = (move) => onChange(width + move.clientX - start);
        handle.onlostpointercapture = () => (handle.onpointermove = null);
      }}
    />
  );
}
