import { motion } from "motion/react";

export default function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <span className="relative flex h-6 w-10 flex-none">
      <input
        className="size-full appearance-none rounded-full bg-white/20 transition-colors checked:bg-accent focus-visible:outline-offset-2"
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <motion.span
        className="pointer-events-none absolute top-[3px] left-[3px] size-4.5 rounded-full bg-[#fff]"
        initial={false}
        animate={{ x: checked ? 16 : 0 }}
        transition={{ type: "spring", stiffness: 600, damping: 35 }}
      />
    </span>
  );
}
