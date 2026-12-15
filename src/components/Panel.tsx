import type { ReactNode } from "react";
import { motion } from "motion/react";
import type { LucideIcon } from "lucide-react";

export function Panel({ title, tools, children }: { title: string; tools?: ReactNode; children: ReactNode }) {
  return (
    <motion.aside initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} className="flex h-full flex-col pr-2.5 pb-1" aria-label={title}>
      <div className="flex h-12 flex-none items-center gap-0.5 pl-1.5">
        <h2 className="flex-1 truncate text-sm font-semibold" title={title}>{title}</h2>
        {tools}
      </div>
      {children}
    </motion.aside>
  );
}

export function Tool({ icon: Icon, label, disabled, onClick }: { icon: LucideIcon; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button className="grid size-7 flex-none place-items-center rounded-md text-white/65 enabled:hover:bg-white/10 enabled:hover:text-white disabled:opacity-40" aria-label={label} title={label} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      <Icon size={18} strokeWidth={1.75} />
    </button>
  );
}
