# Translations

Each language is its own JSON file. Texts missing from a language file automatically appear in German (the source language).

**Adding a language**
1. Copy `en.json`, e.g. to `fr.json`.
2. Under `meta`, adjust the name (`name`), the number format (`numberFormat`: `de` = 1.234,56 or `us` = 1,234.56) and the date placeholders (`dateTokens`).
3. Translate the values in `strings` (the key on the left is always the original German text – do not change it).
4. Add an entry `{"code": "fr", "name": "Français"}` to `languages.json`.
5. Reload the page; the language appears in the settings.

**File structure**
- `strings`: original text → translation.
- `patterns`: texts with variable parts. `match` is a regular expression, `text` the translation. `$1`, `$2` … insert the captures, `$t1` inserts a capture and translates it, `$u2` maps it through `units`.
- `units`: time units (days, weeks, …) for intervals.
