import type { ServerAddon } from "./backend";

const MODRINTH = "https://api.modrinth.com/v2";
const PAPER = "https://fill.papermc.io/v3/projects/paper";

export type SkriptVersion = { number: string; stable: boolean; minecraft: string[] };
export type FoundAddon = ServerAddon & { description: string; icon: string | null };

async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw `Error ${response.status}`;
  return response.json();
}

let versions: Promise<SkriptVersion[]> | null = null;

async function loadVersions() {
  const [skript, paper] = await Promise.all([
    get<{ version_number: string; version_type: string; game_versions: string[] }[]>(`${MODRINTH}/project/skript/version`),
    get<{ versions: Record<string, string[]> }>(PAPER),
  ]);
  const playable = Object.values(paper.versions).flat();
  return skript
    .map((v) => ({ number: v.version_number, stable: v.version_type === "release", minecraft: playable.filter((mc) => v.game_versions.includes(mc)) }))
    .filter((v) => v.minecraft.length > 0);
}

export function skriptVersions() {
  versions ??= loadVersions().catch((e) => {
    versions = null;
    throw e;
  });
  return versions;
}

export async function searchAddons(query: string, minecraft: string, signal: AbortSignal): Promise<FoundAddon[]> {
  const facets = [["categories:paper", "categories:spigot", "categories:bukkit"], [`versions:${minecraft}`]];
  const params = new URLSearchParams({ query: query || "skript addon", index: query ? "relevance" : "downloads", limit: "20", facets: JSON.stringify(facets) });
  const { hits } = await get<{ hits: { project_id: string; slug: string; title: string; description: string; icon_url: string | null }[] }>(`${MODRINTH}/search?${params}`, signal);
  return hits.filter((hit) => hit.slug !== "skript").map((hit) => ({ id: hit.project_id, title: hit.title, description: hit.description, icon: hit.icon_url || null }));
}
