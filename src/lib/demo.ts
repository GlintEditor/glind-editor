import type { Addon, Completion } from "./backend";

export const demoFiles: { path: string; content: string }[] = [
  {
    path: "welcome.sk",
    content: `# Greeting and starter kit

options:
	prefix: &8[&bServer&8]&r

on first join:
	broadcast "{@prefix} &e%player% &7is here for the first time!"
	give player 1 stone sword named "&fStarter sword"
	give player 16 cooked beef
	set {coins::%player's uuid%} to 100

on join:
	set join message to "&8[&a+&8] &7%player%"
	wait 1 second
	send "{@prefix} &7Welcome back, &f%player%&7!" to player
	if {coins::%player's uuid%} is not set:
		set {coins::%player's uuid%} to 0
	send title "&bWelcome" with subtitle "&7%{coins::%player's uuid%}% Coins" to player for 3 seconds

on quit:
	set quit message to "&8[&c-&8] &7%player%"
`,
  },
  {
    path: "commands/heal.sk",
    content: `command /heal [<player>]:
	description: Heals you or another player
	permission: server.heal
	permission message: &cYou don't have permission to do that.
	cooldown: 30 seconds
	trigger:
		set {_target} to arg-1 ? player
		heal {_target}
		set {_target}'s food level to 20
		send "&aYou have been healed." to {_target}
		if {_target} is not player:
			send "&7%{_target}% has been healed." to player
`,
  },
  {
    path: "commands/spawn.sk",
    content: `command /setspawn:
	permission: server.setspawn
	trigger:
		set {spawn} to location of player
		send "&aSpawn set." to player

command /spawn:
	trigger:
		if {spawn} is not set:
			send "&cThere is no spawn yet." to player
			stop
		teleport player to {spawn}
		play sound "entity.enderman.teleport" to player
`,
  },
  {
    path: "system/coins.sk",
    content: `function getCoins(p: offline player) :: number:
	return {coins::%{_p}'s uuid%} ? 0

function addCoins(p: offline player, amount: number):
	add {_amount} to {coins::%{_p}'s uuid%}

command /coins [<offline player>]:
	trigger:
		set {_p} to arg-1 ? player
		send "&7%{_p}% hat &e%getCoins({_p})% Coins&7." to player

on death of player:
	attacker is a player
	addCoins(attacker, 10)
	send "&e+10 Coins" to attacker
`,
  },
  {
    path: "system/-maintenance.sk",
    content: `# The dash at the start of the file name disables this script

on connect:
	player does not have permission "server.maintenance"
	kick player due to "&cThe server is under maintenance."
`,
  },
];

export const demoAddons: Addon[] = [
  { name: "MyAddon", version: "1.2" },
  { name: "OtherAddon", version: "0.4" },
];

export const demoExtensions = [
  {
    path: "ext:myaddon.json",
    content: JSON.stringify(
      {
        name: "MyAddon",
        description: "Example",
        addon: "MyAddon",
        events: ["on mana change"],
        effects: ["restore mana of %players%"],
        conditions: ["%player% has enough mana"],
        expressions: ["mana of %player%"],
        types: ["manapool"],
        snippets: [{ label: "manacommand", description: "Command that restores mana", insert: ["command /mana:", "\ttrigger:", "\t\trestore mana of player"] }],
      },
      null,
      2,
    ),
  },
];

export const demoCompletion = (step: number): Completion => ({
  commit: String(step).repeat(40),
  files: [
    { path: "myaddon.json", content: JSON.stringify({ name: "MyAddon", addon: "MyAddon", version: "1.2", effects: ["restore [the] mana of %players% [by %number%]"], expressions: [{ patterns: ["mana of %player%", "%player%'s mana"], returns: "number" }] }) },
    ...(step > 1 ? [{ path: "otheraddon.json", content: JSON.stringify({ name: "OtherAddon", addon: "OtherAddon", version: "0.4", effects: ["open [a] portal at %location%"] }) }] : []),
  ],
});
