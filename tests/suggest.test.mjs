import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import "./hooks.mjs";

const { parseExtension } = await import("../src/lib/extensions.ts");
const { expand, show, typeKey } = await import("../src/lib/pattern.ts");
const { buildIndex, headersOf, namesIn, placeOf, suggest } = await import("../src/lib/suggest.ts");

const skript = parseExtension("skript.json", readFileSync(new URL("../src/syntax/skript.json", import.meta.url), "utf8"));
const addon = parseExtension("mana.json", JSON.stringify({ name: "Mana", effects: ["restore [the] mana of %players% [by %number%]"], conditions: ["%player% has enough mana"], expressions: [{ patterns: ["mana of %player%", "%player%'[s] mana"], returns: "number" }] }));
const index = buildIndex([skript, addon]);

function at(source, extra = {}) {
  const lines = source.split("\n");
  return suggest({ line: lines.at(-1), headers: headersOf(lines, lines.length - 1), index, ...namesIn([], source), ...extra });
}
const labels = (source) => at(source).map((s) => s.label);
const has = (source, label, within = 40) => {
  const position = labels(source).indexOf(label);
  assert.ok(position >= 0 && position < within, `${JSON.stringify(source)}: "${label}" is at position ${position}\n${labels(source).slice(0, 25).join("\n")}`);
};
const applied = (source, label) => {
  const s = at(source).find((s) => s.label === label);
  assert.ok(s, `${label} is missing: ${labels(source).slice(0, 20).join(" | ")}`);
  return source.split("\n").at(-1).slice(0, s.start) + s.insert;
};

test("patterns from the Skript docs", () => {
  assert.deepEqual(skript.error, null);
  const all = expand("(send|message) %texts% [to [the] %players%]").map(({ parts }) => show(parts));
  assert.deepEqual(new Set(all), new Set(["send %texts%", "message %texts%", "send %texts% to %players%", "message %texts% to %players%"]));
  assert.equal(all[0], "send %texts%");
  assert.equal(show(expand("%item types%'[s] tool[ ]tip[s]")[0].parts), "%item types%'s tooltip");
  assert.equal(show(expand("mark:foo (1¦a|2¦b) \\(%number%\\)")[0].parts), "mark:foo a (%number%)");
  assert.equal(show(expand("chance of 50%")[0].parts), "chance of 50%");
  assert.deepEqual(["item types", "Entities", "boss bars", "time spans", "Text", "strings"].map(typeKey), ["itemtype", "entity", "bossbar", "timespan", "text", "text"]);
});

test("every pattern can be parsed", () => {
  for (const key of ["events", "effects", "conditions", "expressions", "sections"])
    for (const entry of skript[key]) for (const pattern of entry.patterns.filter((p) => !p.includes("\\"))) for (const { parts } of expand(pattern)) assert.doesNotMatch(show(parts), /undefined|\[|\]|\|| {2}/, pattern);
});

test("events at the start of a line", () => {
  has("on jo", "on join", 3);
  has("join", "on join", 5);
  has("com", "command", 3);
  assert.ok(!labels("on jo").some((label) => label.startsWith("send")));
  assert.match(at("on jo").find((s) => s.label === "on join").insert, /^on join:\n\t\$0$/);
});

test("effects inside an event", () => {
  has("on join:\n\tse", "send %objects%", 3);
  has("on join:\n\tse", "set %objects% to %objects%", 6);
  has("on join:\n\ttele", "teleport %entities% to %location%", 10);
  assert.equal(applied('on join:\n\tsend "hi" t', "to %audiences%"), '\tsend "hi" to ${1:audiences}');
  has("on join:\n\trest", "restore mana of %players%", 5);
  assert.equal(applied("on join:\n\trestore mana of player b", "by %number%"), "\trestore mana of player by ${1:number}");
});

test("expressions in the middle of a line", () => {
  has('on join:\n\tsend "hi" to pl', "player", 3);
  has("on join:\n\tset {x} to man", "mana of %player%", 10);
  assert.equal(applied("on join:\n\tset {x} to player's man", "mana"), "\tset {x} to player's mana");
  has("on join:\n\tset {x} to player's hea", "health", 10);
  has("on join:\n\tgive player diamond sw", "diamond sword", 60);
  has("on join:\n\tset player's gamemode to crea", "creative", 15);
});

test("conditions", () => {
  has("on join:\n\tif player has perm", "permission %texts%", 5);
  has("on join:\n\tif player has en", "enough mana", 5);
  has("on join:\n\tif player is sn", "sneaking", 5);
});

test("event values match the event", () => {
  has("on break:\n\tset {x} to event-", "event-block", 5);
  has("on join:\n\tkill pl", "player", 3);
});

test("commands, options, variables and functions", () => {
  has("command /heal:\n\ttri", "trigger", 1);
  assert.ok(labels("command /heal:\n\tpe").every((label) => label.startsWith("permission")));
  assert.deepEqual(labels("options:\n\tpre"), []);
  assert.deepEqual(labels("options:\n\tprefix: x\non join:\n\tsend \"{@pr"), ["prefix"]);
  assert.deepEqual(labels("on join:\n\tset {_kills} to 1\n\tset {coins::%player%} to 1\n\tadd 1 to {_ki"), ["_kills"]);
  has("function heal(p: player, n: number = 5) :: number:\n\treturn 1\non join:\n\tset {x} to hea", "heal(p: player, n: number = 5) :: number", 3);
  assert.equal(applied("function heal(p: player, n: number = 5):\n\tstop\non join:\n\thea", "heal(p: player, n: number = 5)"), "\theal(${1:p})");
});

test("strings and comments", () => {
  assert.deepEqual(labels('on join:\n\tsend "pl'), []);
  assert.deepEqual(labels("on join:\n\t# pl"), []);
  has('on join:\n\tsend "Hello %pl', "player", 3);
  assert.equal(placeOf('send "%player%" to ').mode, "code");
  assert.equal(placeOf('send "{@prefix} &7#a').mode, "string");
});

test("fast enough for every keystroke", () => {
  const lines = ["on join:\n\ts", 'on join:\n\tsend "hi" to p', "on join:\n\tset {x} to l", "on join:\n\tif player i", "on join:\n\tgive player d"];
  for (const line of lines) at(line);
  const start = performance.now();
  for (let i = 0; i < 20; i++) for (const line of lines) at(line);
  const each = (performance.now() - start) / 100;
  console.log(`${each.toFixed(1)} ms per suggestion`);
  assert.ok(each < 40, `${each} ms`);
});
