# Frontend scripts

Plain classic scripts, no bundler. `index.html` loads them **sequentially in this order** and they share one global scope, so a file may only use identifiers defined in files before it (or lazily at call time).

| File             | Content                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------- |
| `core.js`        | `$`, shared state `S`, language/number/date/currency settings, translation engine, `api()`, theme |
| `ui.js`          | bike types, categories, component properties, `form()` dialog generator, `modal()`                |
| `bikes.js`       | bike artwork, bike form, start page                                                               |
| `settings.js`    | settings page                                                                                     |
| `bike-detail.js` | bike page and tab navigation (`TABS`)                                                             |
| `components.js`  | component cards, forms, actions `A.*`                                                             |
| `bike-tabs.js`   | `TAB.*` renderers: overview, components, maintenance, history, documents, statistics              |
| `checklist.js`   | checklist data loader and equipment tags                                                          |
| `wear.js`        | `TAB.verschleiss`, wear chart                                                                     |
| `documents.js`   | document actions                                                                                  |
| `export.js`      | backup export/import dialogs, PDF handout (marker picture)                                        |
| `stock.js`       | component stock page                                                                              |
| `maintenance.js` | maintenance form and checklist dialog                                                             |
| `tools.js`       | tool stock pages, tool/component assignment                                                       |
| `main.js`        | hash router (started last)                                                                        |

Routes: `#/`, `#/bike/ID/TAB`, `#/stock`, `#/tools`, `#/tool/ID`, `#/settings`.

Conventions: UI strings are German (source language) and translated at runtime via `frontend/i18n`. Format with `prettier` (`.prettierrc.json` at the project root). To add a script, put it in the `files` list in `index.html`.
