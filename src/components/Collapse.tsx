import type { ReactNode } from "react";
import { motion, useIsPresent } from "motion/react";

export default function Collapse({ className = "", children }: { className?: string; children: ReactNode }) {
  const present = useIsPresent();
  return (
    <motion.div
      className={`overflow-hidden ${className}`}
      inert={!present}
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
    >
      {children}
    </motion.div>
  );
}
