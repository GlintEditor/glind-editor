import { readFileSync, writeFileSync } from "node:fs";

const source = process.argv[2] ?? "../glind-autotab/addons/skript.json";
const data = JSON.parse(readFileSync(source, "utf8"));

for (const key of Object.keys(data))
  if (Array.isArray(data[key]) && key !== "snippets") data[key] = data[key].map(({ description, example, ...entry }) => entry);

writeFileSync("src/syntax/skript.json", JSON.stringify(data) + "\n");
console.log(`Bundled the syntax of Skript ${data.version}.`);
