import { motion } from "motion/react";

export default function Highlight({ id, className = "rounded-lg" }: { id: string; className?: string }) {
  return <motion.span layoutId={id} className={`pointer-events-none absolute inset-0 bg-mark/24 ${className}`} />;
}
