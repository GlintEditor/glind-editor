import { useEffect, useRef } from "react";
import { motion } from "motion/react";
import { useQuestion } from "../lib/confirm";

export default function ConfirmDialog() {
  const question = useQuestion();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (question) dialog.current?.showModal();
  }, [question]);

  if (!question) return null;
  return (
    <motion.dialog
      ref={dialog}
      initial={{ opacity: 0, scale: 0.95, y: 8 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      className="m-auto w-100 max-w-[90vw] rounded-2xl bg-pop p-5 text-sm text-white shadow-2xl ring-1 ring-white/10 backdrop:animate-fade backdrop:bg-[#000]/50"
      aria-labelledby="question"
      onCancel={(e) => { e.preventDefault(); question.answer(false); }}
      onMouseDown={(e) => e.target === e.currentTarget && question.answer(false)}
    >
      <h2 id="question" className="text-base font-semibold">{question.title}</h2>
      <p className="mt-1.5 whitespace-pre-line text-white/75">{question.text}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button className="h-9 rounded-lg bg-white/8 px-4 hover:bg-white/14" autoFocus onClick={() => question.answer(false)}>Cancel</button>
        <button className={`h-9 rounded-lg px-4 font-semibold hover:opacity-90 ${question.danger ? "bg-[#c93a2e] text-[#fff]" : "bg-accent text-ink"}`} onClick={() => question.answer(true)}>{question.action}</button>
      </div>
    </motion.dialog>
  );
}
