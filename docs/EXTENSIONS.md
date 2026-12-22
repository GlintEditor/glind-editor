# Extensions

An extension is a JSON file that teaches the editor syntax: it highlights it and suggests it.
Create and edit extensions under “Extensions” at the bottom left. Changes apply as soon as you save.

```json
{
  "name": "MyAddon",
  "description": "Mana for players",
  "addon": "MyAddon",
  "events": ["on mana change"],
  "effects": ["restore mana of %players%"],
  "conditions": ["%player% has enough mana"],
  "expressions": ["mana of %player%"],
  "types": ["manapool"],
  "snippets": [
    {
      "label": "manacommand",
      "description": "Command that restores mana",
      "insert": ["command /${1:mana}:", "\ttrigger:", "\t\trestore mana of player"]
    }
  ]
}
```

- All fields are optional.
- `%…%` is a placeholder. Tab moves from one to the next after inserting.
- `addon` is the plugin name from its `plugin.yml`. The extension is then only active if the plugin is on the server. The switch on the Extensions page takes precedence.
- In `insert`, `${1:text}` is a placeholder and `$0` is where the cursor ends up.
- Patterns such as `[the]` and `(a|b)` work. The README of `glind-autotab` explains every field.

To share an extension with everyone, add it to the `glind-autotab` repository.
