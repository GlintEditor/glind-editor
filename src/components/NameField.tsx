import { useState, type FormEvent } from "react";
import { field } from "./rows";

export type Naming = "script" | "folder";

const texts: Record<Naming, { label: string; placeholder: string }> = {
  script: { label: "Name of the new script", placeholder: "Script, e.g. commands/shop" },
  folder: { label: "Name of the new folder", placeholder: "Folder, e.g. commands" },
};

type Props = {
  kind: Naming;
  folder: string;
  onCreate: (name: string) => Promise<void>;
  onCancel: () => void;
};

export default function NameField({ kind, folder, onCreate, onCancel }: Props) {
  const [name, setName] = useState(folder);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || name === folder) return onCancel();
    try {
      await onCreate(name);
    } catch (message) {
      setError(String(message));
    }
  }

  return (
    <form className="mb-1.5 flex-none" onSubmit={submit}>
      <input
        className={field}
        type="text"
        autoFocus
        placeholder={texts[kind].placeholder}
        aria-label={texts[kind].label}
        spellCheck={false}
        value={name}
        onChange={(e) => { setName(e.target.value); setError(""); }}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
        onBlur={() => (!name.trim() || name === folder) && onCancel()}
      />
      {error && <p className="px-2 py-1 text-xs text-danger" role="alert">{error}</p>}
    </form>
  );
}
