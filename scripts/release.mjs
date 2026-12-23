import { readFileSync, writeFileSync } from "node:fs";

const [tag = "", target = "src-tauri/tauri.conf.json"] = process.argv.slice(2);
const version = tag.replace(/^v/, "");
const { owner, app, updateKey } = JSON.parse(readFileSync("github.json", "utf8"));

if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`"${tag}" is not a version like v1.2.3.`);
if (!owner || !app || !updateKey) throw new Error("github.json is missing owner, app or updateKey. See TODO.md.");

const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
config.version = version;
config.plugins.updater.pubkey = updateKey;
config.bundle.targets = ["nsis"];
config.bundle.createUpdaterArtifacts = true;
writeFileSync(target, JSON.stringify(config, null, 2) + "\n");
console.log(`Prepared version ${version}.`);
