# BikeLog – Know your bike.

**Know the feeling?** You can't remember when you last oiled the chain on your bike, or where you bought the bell? With BikeLog you manage and document your bike with all its components: what is installed, when it was serviced, what it cost and how worn it is. Spare parts live in the **component storage**, your tools in the **tool stock** – so you also know what you still have in the cellar and which tool fits which job.

BikeLog is a self-hosted bike and component manager: multiple bikes, installed parts with a complete history, a maintenance log with automatic due checks, an inspection checklist, a wear log, documents, a component storage for spare parts, a tool stock, and statistics. It runs entirely locally in one Docker container – no cloud, no account.

Stack: FastAPI + SQLite + vanilla JavaScript (no build step). The UI is available in German (source language) and English.

## Screenshots

All screenshots show demo data (English UI).

| | |
|---|---|
| ![Dashboard](docs/screenshots/dashboard.png) | ![Dashboard, dark theme](docs/screenshots/dashboard-dark.png) |
| **Dashboard** with maintenance traffic light, tile or list view (light and dark theme) | |
| ![Bike with component markers](docs/screenshots/bike-overview.png) | ![Components](docs/screenshots/components.png) |
| **Bike page** with numbered component markers on the bike graphic | **Components**: type and title, details and buttons fold out |
| ![Maintenance log](docs/screenshots/maintenance-log.png) | ![Add maintenance](docs/screenshots/maintenance-form.png) |
| **Maintenance log**: years collapsible, sortable, PDF export | **Maintenance entry**: several components, checklist matching each component |
| ![Wear](docs/screenshots/wear.png) | ![Mobile](docs/screenshots/mobile-bike.png) |
| **Wear log** with limits and history | **Phone layout** (tables become cards) |
| ![Rear, side and cockpit view](docs/screenshots/bike-views.png) | |
| **Optional rear and cockpit views** next to the side view (setting "Also show rear and cockpit views") | |

## Features

- **Dashboard** with tile or list view, maintenance traffic light (green/yellow/red), key figures and total value
- **Bikes** with type (incl. cargo bike), colour, dimensions, mileage, operating hours, own photo and a matching illustration. E-bikes additionally store the motor type (mid-drive or hub motor), which drives the relevant inspection and wear items
- **Interactive bike graphic:** components are placed and moved in an explicit edit mode (one merged dropdown: unplaced components first, then new components by category) (so a click on a component never moves it by accident); positions are stored normalised (0–1)
- **Optional rear and cockpit views:** switch on "Also show rear and cockpit views" in the settings to get two more graphics next to the side view (rear on the left, cockpit on the right; on phones rear above and cockpit below). Components can be placed there too, but only suitable categories (no motor in the cockpit, no bell in the rear view); the side view accepts everything. Both views have placeholder drawings and can use their own uploaded images (bike edit dialog)
- **Components** in 33 categories (incl. chainring, front derailleur and belt) with category-specific properties (the list shows only type and title; details and buttons fold out via an arrow), marker colour and service interval (days … years, kilometres, hours). Replacing a part archives the old one with its removal date (optionally as a 1:1 swap that starts from the old part's data); archived components can be shown or hidden; search and category filter
- **Own bike photo** (shown completely, never cropped): the user chooses whether it is only the preview or also the graphic for placing components (and for the PDF handout).
- **Equipment per bike**: drive (chain/belt), shifting (derailleur/hub gears) and brake type (mechanical/hydraulic rim or disc brake). Components that contradict it cannot be created (no rotors with rim brakes, no chain or chainring with a belt drive, no belt with a chain drive, no cassette/derailleur with hub gears, no battery/motor on a non-e-bike).
- **Documents**: upload per bike, search/filter, tick several (or all) and download them as one ZIP sorted by category.
- **Maintenance log** with costs, parts and intervals; sorted by date (newest first, reversible) or by cost, with collapsible years (only the current year is open by default). Kinds: Service, Repair, Cleaning, Other. One entry can cover several components; a service sets the last-service date/mileage of its components (their interval is configured on the component). Receipts and photos (PDF/JPG/PNG/WEBP) can be attached to an entry; they also appear in the Documents tab under "Wartungsbeleg". The log can be exported as PDF (single entry, selection or all). Optional checklist (only for "Service") per entry (done / not done / not applicable), shown only after a component is chosen and filtered by the bike's equipment (drive, shifting, brake type, e-bike) and the component's properties (Carbon material, tubeless, electronic shifting); once a component is chosen only the matching checklist items are shown (e.g. only motor items for a motor)
- **Inspection:** the inspection tab was removed for a redesign; the checklist data and the backend (checks, due intervals) are kept
- **Wear log:** measurements per wear item (chain, chainring, belt, pads, discs, cassette, sealant, front and rear suspension, battery), with limits (a component's own limit, e.g. minimum pad thickness, replaces the default and turns values red when reached), line chart, mapping to installed components (a due maintenance is flagged; a reached limit turns the bike status red and marks the placed component). A component can be assigned to one wear item only and archiving of a series (e.g. after changing brake pads). Chain, chainring, belt, discs, cassette, sealant and suspension can be hidden if they do not apply to a bike; battery capacity appears for e-bikes only
- **Documents** (PDF, JPG, PNG, WEBP) with search and filters, optionally linked to a component and shown on its detail page
- **Warranty:** dealer, duration, end date with status and receipt
- **Component storage** (dashboard button "Component storage") for spare parts (quantity, condition, location), installable directly on a bike
- **Tool stock** (dashboard button "Tool stock"): name, manufacturer, model, shop link, price, purchase date, receipt upload, note. Tools can be assigned to components, archived (e.g. when broken) or deleted
- **Statistics:** cost per year, cost per kilometre, component changes, weight development
- **Archiving bikes:** a bike can be archived instead of deleted; it disappears from the overview, statistics and maintenance status but keeps all data and can be restored
- **Backup and export:** in the settings, export everything or selected bikes as a ZIP (`manifest.json`, `data.json`, uploaded files) and import such a ZIP into another instance – either added to the existing data (all ids are renumbered) or replacing it. On a bike's page, "PDF export" creates a handout with the bike picture, numbered component markers and a component list
- **Settings:** language, date format, number format, currency, dark/light/auto, accent colour, optional rear/cockpit views – stored on the server, so every browser and device shows the same

## Quick start

Requires Docker with Compose.

```bash
git clone <your-repository> bikelog
cd bikelog
docker compose up -d --build
```

BikeLog is then available at <http://localhost:8080>. After updating the code, run the command again with `--build`.

## Data and backup

All data lives in `./data` (Docker volume):

| Path | Content |
| --- | --- |
| `data/bikelog.db` | SQLite database |
| `data/uploads/` | bike photos, tool receipts |
| `data/docs/` | uploaded documents (not served publicly) |

A backup is a copy of this folder (ideally with the container stopped). Data survives restarts and updates; new columns are added automatically on startup. Change the port in `docker-compose.yml` (`"8080:8000"`).

## Security

BikeLog has **no login**. Run it on a local network or behind a reverse proxy with authentication – never unprotected on the internet. Uploads are checked for type (extension and file signature) and size, and file names are assigned by the server. The app makes no outbound network connections.

## Development

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
DATA_DIR=./data uvicorn backend.main:app --reload   # http://localhost:8000
pytest                                              # tests (pytest.ini sets the path)
```

### Project structure

```
backend/main.py          FastAPI app, database schema, business logic (sections are marked by banner comments)
frontend/index.html      page shell; loads the scripts below in order
frontend/css/style.css   all styles (light/dark themes via CSS variables)
frontend/js/             one file per area (incl. export.js: backup dialogs and PDF picture); see frontend/js/README.md for the load order
frontend/checklist.json  inspection checklist and wear items (edit directly, see below)
frontend/bikes/          bike illustrations (SVG): <view>_<type>_<colour>.svg, view = side|rear|cockpit, colour = white|black (see below)
frontend/i18n/           translations (see frontend/i18n/README.md)
tools/check_i18n.py      lists checklist texts still missing in a language file (run after editing checklist.json)
tests/test_core.py       API tests
Dockerfile, docker-compose.yml
```

### Architecture in brief

- **Database:** SQLite via `sqlite3`. Tables are created from a column list (`F` in `main.py`) and extended with missing columns at startup. Child tables reference the bike with `ON DELETE CASCADE`.
- **Validation:** `clean()` keeps only known columns and checks values. Endpoints validate *before* writing so an error never leaves a write lock behind.
- **Component properties** per category are stored as JSON in `components.props` and defined in `PROPS` (`frontend/js/ui.js`).
- **Dates** are stored as ISO (`YYYY-MM-DD`) and formatted only in the UI.
- **Due status:** `due_items()` computes per entry and component whether something is due (yellow: soon, red: overdue); `inspection_due()` adds the inspection intervals.
- **Wear log:** series are rows in `wear`; `wear_map` links a wear item to a component. Replacing a component archives its series and starts a new one.

### API overview

| Area | Endpoints |
| --- | --- |
| Bikes | `GET/POST /api/bikes`, `GET/PUT/DELETE /api/bikes/{id}`, `POST /api/bikes/{id}/archive`, `…/restore`, `POST/DELETE /api/bikes/{id}/image?view=side\|rear\|cockpit` |
| Components | `POST /api/components`, `PUT/DELETE /api/components/{id}`, `POST …/{id}/replace`, `…/archive`, `…/to-stock`, `GET /api/components/current` |
| Maintenance | `POST /api/maintenance`, `PUT/DELETE /api/maintenance/{id}`, `POST /api/bikes/{id}/maintenance-pdf` |
| Inspection | `POST /api/bikes/{id}/checks`, `DELETE /api/checks/{id}` |
| Wear | `POST /api/bikes/{id}/wear`, `POST …/wear/archive`, `PUT …/wear-map`, `DELETE /api/wear/{id}` |
| Documents | `POST /api/bikes/{id}/documents`, `GET /api/documents/{id}/download`, `DELETE /api/documents/{id}` |
| Stock | `GET/POST /api/stock`, `PUT/DELETE /api/stock/{id}`, `POST /api/stock/{id}/install` |
| Tools | `GET/POST /api/tools`, `GET/PUT/DELETE /api/tools/{id}`, `…/archive`, `…/restore`, `PUT …/components`, `PUT /api/components/{id}/tools`, `…/receipt` |
| Backup | `GET /api/export?bikes=1,2`, `POST /api/import/preview`, `POST /api/import` (multipart `file`, `mode=add|replace`), `POST /api/bikes/{id}/export-pdf` |
| Misc | `GET /api/stats`, `GET /api/version`, `GET/PUT /api/settings` (UI preferences) |

Interactive API docs are served at `/docs`.

## Known limitations

- Checklist texts exist in German only (the UI strings are translated).
- A migration to PostgreSQL is possible (plain SQL) but not implemented.
- Date and number fields are masked while typing at the end of the text; editing in the middle is normalised on save.

## Languages

German (default) and English. Translations live in `frontend/i18n/*.json`; see `frontend/i18n/README.md` for adding a language.

## License

BikeLog is free software under the **GNU Affero General Public License v3.0** (AGPL-3.0, SPDX: `AGPL-3.0-only`). You may use, study, change and share it, and contributions are welcome. If you distribute a modified version, or run one as a network service for other users, you must offer those users the corresponding source code under the same licence. Full text: <https://www.gnu.org/licenses/agpl-3.0.html>

Source code and issue tracker: <https://github.com/prsmr/bikelog>

## Checklist data (`frontend/checklist.json`)

The file is shipped as is and edited by hand; nothing generates it. German texts are the source language and are translated through `frontend/i18n/<lang>.json` like the rest of the UI (check with `python3 tools/check_i18n.py`).

- `rhythm`: groups (`monat`, `quartal`, `halbjahr`, `jahr`, ...) with `items`. Item `id` = `<group>.<slug>`; the part before the dot is the due interval used by the backend, so keep it. Fields: `name`, optional `how`, `limit`, `tool`, `who`, `tags` (conditions such as `CARBON`, `KETTENSCHALTUNG`, `E-BIKE`, `STECKACHSE`) and `cats` (component categories the item belongs to).
- `wear`: wear-log items with `key`, `name`, `limit` (text), `limits` (numbers for the chart), `unit`, `min` (true = the value must stay above the limit), `lp` (component property names holding an individual limit), `tags`, `cats`, `hideable`.

## Bike illustrations (`frontend/bikes/`)

File names are `<view>_<type>_<colour>.svg`:

- `view`: `side` (one per bike type), `rear`, `cockpit` (only for some types; others fall back to `rear_trekking` / `cockpit_default`).
- `type`: `road`, `gravel`, `mtb_full`, `mtb_hardtail`, `city`, `dutch`, `trekking`, `folding`, `fat`, `recumbent`, `kids`, `cargo`, `bmx`, `tandem` (rear: `road`, `mtb`, `city`, `trekking`; cockpit: `road`, `default`).
- `colour`: every drawing exists twice – `white` (light lines, shown in the dark theme) and `black` (shown in the light theme, also used for the PDF).

The mapping from the stored (German) bike type to these ids is `BK`, `VIEWART` and `viewFile()` in `frontend/js/bikes.js`. To add a drawing, add the `_white`/`_black` pair and extend that mapping.
