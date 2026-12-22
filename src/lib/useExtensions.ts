import { useMemo } from "react";
import skript from "../syntax/skript.json?raw";
import { isExtension } from "./backend";
import { isEnabled, parseExtension, sameName } from "./extensions";
import { useTestServer } from "./server";
import { useSettings } from "./settings";
import { useUpdates } from "./updates";
import type { useWorkspace } from "./workspace";

const bundled = parseExtension("skript.json", skript);

export function useExtensions({ files, addons }: ReturnType<typeof useWorkspace>) {
  const { extensions: choices } = useSettings();
  const { files: shared } = useUpdates();
  const { config } = useTestServer();
  const sources = JSON.stringify(files.filter((file) => isExtension(file.path)).map((file) => [file.path, file.saved]));
  const all = useMemo(() => (JSON.parse(sources) as [string, string][]).map(([path, source]) => parseExtension(path, source)), [sources]);
  const parsed = useMemo(() => shared.map(({ path, content }) => parseExtension(`repo:${path}`, content)), [shared]);
  const community = useMemo(() => parsed.filter((e) => !sameName(e.name, "Skript")), [parsed]);
  const installed = useMemo(() => [...addons, ...(config?.addons ?? []).map(({ title }) => ({ name: title, version: "" }))], [addons, config]);
  const enabled = useMemo(
    () => [
      ...all.filter((extension) => isEnabled(extension, choices, addons)),
      ...community.filter((extension) => (installed.length ? isEnabled(extension, choices, installed) : !extension.error && (choices[extension.path] ?? true))),
    ],
    [all, community, choices, addons, installed],
  );
  const suggested = useMemo(() => [parsed.find((e) => sameName(e.name, "Skript") && !e.error) ?? bundled, ...enabled], [parsed, enabled]);
  return { all, community, enabled, suggested };
}
