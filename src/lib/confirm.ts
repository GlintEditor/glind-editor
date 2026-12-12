import { useSyncExternalStore } from "react";

export type Question = { title: string; text: string; action: string; danger?: boolean };
type Open = Question & { answer: (yes: boolean) => void };

let open: Open | null = null;
const listeners = new Set<() => void>();

function show(next: Open | null) {
  open = next;
  listeners.forEach((listener) => listener());
}

export function confirm(question: Question) {
  open?.answer(false);
  return new Promise<boolean>((done) =>
    show({
      ...question,
      answer: (yes) => {
        show(null);
        done(yes);
      },
    }),
  );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useQuestion = () => useSyncExternalStore(subscribe, () => open);
