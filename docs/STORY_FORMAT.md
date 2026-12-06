# Writing guide and story format

## Passage text
| You write | Readers see |
|---|---|
| `**bold**` | **bold** |
| `*italic*` | *italic* |
| `{{gold}}` | the current value of the variable `gold` |
| a blank line | a new paragraph |
| a single line break | a line break |

HTML is shown as text, never run.

## Variables, conditions and effects
Declare variables on the **Story** page (number, yes/no, text). Turn on **Advanced mode** in Settings to edit conditions and effects on each choice.

**Condition**: the choice is only shown when it is true.
```
gold >= 10
hasKey && !metDragon
name == "Ann" or trust > 2
(gold - 5) * 2 >= 10
```
Operators: `== != < <= > >=`, `&& || !` (or `and or not`), `+ - * / %`, parentheses. Text uses `"double"` or `'single'` quotes.

**Effects**: applied when the reader picks the choice, separated by `;` or new lines.
```
gold -= 5; hasKey = true
trust += 1
name = "Captain " + name
```
Assignments: `= += -= *= /=`. A variable keeps its type: a number cannot become text.

Renaming a variable on the **Story** page updates every condition, effect and `{{name}}` that uses it. To change words elsewhere, use **Search** (Ctrl+Shift+F); search and replace never touches conditions or effects.

If a condition or effect has a mistake, the editor shows it in red and the Map's issues list reports it. While playing, a broken condition hides that choice and a broken effect is skipped, so readers never see a crash.

## Codex triggers
An entry is sent to the AI when its **name** or any **Also triggered by** word appears (whole word, any case) in the current passage, the passages just before it, or the choice being written. **Always send to the AI** includes it every time. Entries are dropped from the end first if the context budget is exceeded.

## File format
Stories are saved as JSON (`*.branchloom.json`), validated by `storySchema` in `src/core/model.ts`. Top-level fields:

| Field | Type | Notes |
|---|---|---|
| `schemaVersion` | `1` | bumped on format changes, with a migration |
| `id`, `title`, `author`, `description`, `tags` | strings | |
| `rating` | `general` · `teen` · `mature` | guides AI content |
| `mode` | `text` (`vn`, `hybrid` reserved for v0.3) | |
| `startPassageId` | id or null | |
| `passages` | object of `Passage` by id | title, body, summary, notes, tags, position, choices, ending |
| `variables` | list | name, type, initial, description |
| `setup` | object | premise, genre, style, pov, tense, aiInstructions |
| `codex` | `{ templates, entries }` | custom entry types and entries |

Exports: **HTML** (one self-contained page with the player), **Twee 3** for Twine with the SugarCube format (conditions → `<<if>>`, effects → setter links, variables → `StoryInit`), **JSON** (the file itself).
