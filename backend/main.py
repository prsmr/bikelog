"""BikeLog backend: FastAPI + SQLite (no ORM). One file, organised in sections:
schema/helpers -> due/inspection logic -> bikes -> documents -> components -> stock -> maintenance ->
inspection/wear -> tools -> static frontend. UI texts and validation messages are German (source language).
"""
import re, sqlite3, json, os, uuid, calendar, zipfile, tempfile, datetime as dt
from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.background import BackgroundTask

# ---- Configuration and schema ----
# DATA_DIR holds the SQLite file and uploads (mounted as ./data in Docker).
DATA = os.environ.get("DATA_DIR", "/data"); UP = f"{DATA}/uploads"
DD = f"{DATA}/docs"; os.makedirs(UP, exist_ok=True); os.makedirs(DD, exist_ok=True)
# F: columns per table (id is implicit). Used for validation (clean) and inserts.
F = {
 "bikes": "name manufacturer model type ebike motor_type drive gearing brake image_use image_rear image_cockpit purchase_date price frame_no frame_size wheel_size weight km hours url image color_name color_hex dealer warranty_value warranty_unit profile archived archived_date".split(),
 "components": "bike_id category manufacturer model kind part_no serial price purchase_date installed removed weight km url comment props x y xr yr xc yc archived color interval_value interval_unit last_service last_service_km dealer".split(),
 "maintenance": "bike_id date km hours component_id component_ids kind description parts cost labor_h comment interval_months interval_km interval_hours checklist".split(),
 "stock": "category manufacturer model kind part_no serial price purchase_date weight quantity location condition comment url props created".split(),
 "documents": "bike_id component_id maint_id category name stored mime size created".split(),
 "tools": "name manufacturer model url price purchase_date note created archived archived_date archive_reason receipt receipt_name".split(),
 "checks": "bike_id item_id date km note maint_id".split(),
 "wear": "bike_id key date km value note component_id archived archived_date".split(),
 "wear_map": "bike_id key component_id".split()}
# NUM: columns stored as numbers; MULTI: categories that may exist several times per bike.
NUM = set("price weight km hours cost labor_h x y xr yr xc yc interval_months interval_km interval_hours ebike archived size maint_id component_id interval_value last_service_km quantity warranty_value".split())
MULTI = {"Zubehör","Sonstige","Reifen","Schläuche","Felgen","Naben","Laufrad","Bremsscheiben","Bremsbeläge","Pedale"}

# SQLite connection with foreign keys on (cascade deletes by bike_id).
def db():
    c = sqlite3.connect(f"{DATA}/bikelog.db"); c.row_factory = sqlite3.Row
    c.execute("pragma foreign_keys=on"); return c

# Columns renamed in later versions (table -> old name -> new name); init() renames them in existing databases.
RENAMED = {"bikes": {"image_heck": "image_rear"}, "components": {"xh": "xr", "yh": "yr"}}
# Create tables and migrate old databases (adds missing columns).
def init():
    c = db()
    for t, cols in F.items():
        d = ["id integer primary key autoincrement"]
        for k in cols:
            s = f"{k} {'REAL' if k in NUM else 'TEXT'}"
            if k == "bike_id": s += " NOT NULL REFERENCES bikes(id) ON DELETE CASCADE"
            if k == "name": s += " NOT NULL"
            if k == "props": s += " DEFAULT '{}'"
            if k == "archived": s += " DEFAULT 0"
            d.append(s)
        c.execute(f"create table if not exists {t} ({','.join(d)})")
        have = {r[1] for r in c.execute(f"pragma table_info({t})")}
        for old, new in RENAMED.get(t, {}).items():  # migration: German view names ("heck") became "rear"
            if old in have and new not in have: c.execute(f"alter table {t} rename column {old} to {new}"); have = (have - {old}) | {new}
        for k in cols:  # simple migration: add columns that older databases lack
            if k not in have: c.execute(f"alter table {t} add column {k} {'REAL' if k in NUM else 'TEXT'}{' DEFAULT 0' if k == 'archived' else ''}")
    c.execute("create table if not exists settings (key text primary key, value text)")  # UI preferences shared by all browsers
    c.execute("create table if not exists tool_links (tool_id integer not null references tools(id) on delete cascade, component_id integer not null references components(id) on delete cascade, primary key (tool_id, component_id))")
    # Migration: "E-Bike" is a flag now, not a type; mountain bikes are split into full-suspension and hardtail
    c.execute("update bikes set ebike=1, type='Trekkingrad' where type='E-Bike'")
    c.execute("update bikes set ebike=1, type='Mountainbike (Fully)' where type='E-MTB'")
    c.execute("update bikes set type='Mountainbike (Hardtail)' where type='Mountainbike'")
    # Migration: category "Laufräder" is now "Laufrad"; tubeless property renamed to "Tubeless"
    for t in ("components", "stock"): c.execute(f"update {t} set category='Laufrad' where category='Laufräder'")
    for t in ("components", "stock"):
        for r in c.execute(f"select id, props from {t} where props like '%Tubeless (ja/nein)%'").fetchall():
            p = json.loads(r["props"] or "{}"); p["Tubeless"] = p.pop("Tubeless (ja/nein)"); c.execute(f"update {t} set props=? where id=?", (json.dumps(p), r["id"]))
    # Migration: drive / shifting / brake choices of existing bikes are derived from their type and parts
    for bk in c.execute("select id, type from bikes where drive is null and gearing is null and brake is null").fetchall():
        has = lambda *cats: c.execute(f"select 1 from components where bike_id=? and archived=0 and category in ({','.join('?'*len(cats))})", (bk["id"], *cats)).fetchone() is not None
        hol = bk["type"] == "Hollandrad"
        c.execute("update bikes set drive=?, gearing=?, brake=? where id=?",
                  ("Riemenantrieb" if has("Riemen") and not has("Kette") else "Kettenantrieb",
                   "Nabenschaltung" if hol and not has("Schaltwerk", "Kassette") else "Kettenschaltung",
                   "Hydraulische Scheibenbremse" if has("Bremsscheiben") or not hol else "Mechanische Felgenbremse", bk["id"]))
    # Migration: the maintenance kinds "Bremsen" and "Gabelservice" no longer exist; multiple components per entry
    c.execute("update maintenance set kind='Service' where kind in ('Bremsen','Gabelservice')")
    c.execute("update maintenance set component_ids='['||cast(cast(component_id as integer) as text)||']' where component_ids is null and component_id is not null")
    # Migration: the single suspension wear item was split into front/rear
    c.execute("update wear set key='federung_v' where key='federung'")
    c.execute("update wear_map set key='federung_v' where key='federung'")
    c.commit(); c.close()
init()

# ---- App setup ----
VERSION = "1.0.0"
app = FastAPI(title="BikeLog", version=VERSION)

@app.get("/api/version")
def version():
    return {"version": VERSION}

@app.middleware("http")
async def no_cache_ui(request, call_next):
    resp = await call_next(request)
    if not request.url.path.startswith(("/api", "/files")):
        resp.headers["Cache-Control"] = "no-cache"  # UI updates are visible immediately
    return resp

# ---- Validation and row helpers ----
# clean: keep only known columns of table t, check types/ranges, raise 422 on invalid values.
# Allowed values of the drive/shifting/brake choices of a bike.
OPT = {"image_use": ("Nur Vorschau", "Vorschau und Platzierung"), "drive": ("Kettenantrieb", "Riemenantrieb"), "gearing": ("Kettenschaltung", "Nabenschaltung"),
       "brake": ("Mechanische Felgenbremse", "Hydraulische Felgenbremse", "Mechanische Scheibenbremse", "Hydraulische Scheibenbremse")}
# Which component categories a bike's equipment rules out: (category, predicate on the bike row, message).
RULES = [("Bremsscheiben", lambda b: "Felgenbremse" in (b.get("brake") or ""), "Bei einer Felgenbremse kann keine Bremsscheibe angelegt werden"),
         ("Kette", lambda b: b.get("drive") == "Riemenantrieb", "Bei Riemenantrieb kann keine Kette angelegt werden"),
         ("Kettenblatt", lambda b: b.get("drive") == "Riemenantrieb", "Bei Riemenantrieb kann kein Kettenblatt angelegt werden"),
         ("Riemen", lambda b: b.get("drive") == "Kettenantrieb", "Bei Kettenantrieb kann kein Riemen angelegt werden"),
         ("Kassette", lambda b: b.get("gearing") == "Nabenschaltung", "Bei Nabenschaltung kann keine Kassette angelegt werden"),
         ("Schaltwerk", lambda b: b.get("gearing") == "Nabenschaltung", "Bei Nabenschaltung kann kein Schaltwerk angelegt werden"),
         ("Akku", lambda b: not b.get("ebike"), "Ohne E-Bike kann kein Akku angelegt werden"),
         ("Motor", lambda b: not b.get("ebike"), "Ohne E-Bike kann kein Motor angelegt werden")]
# Which component categories can be placed in the rear and cockpit view; the side view takes every component.
VIEWCATS = {"rear": {"Rahmen", "Dämpfer", "Laufrad", "Felgen", "Naben", "Reifen", "Schläuche", "Sattel", "Sattelstütze", "Pedale", "Kette", "Riemen", "Kassette", "Schaltwerk",
                     "Bremsanlage", "Bremsscheiben", "Bremsbeläge", "Beleuchtung", "Motor", "Akku", "Sonstige"},
            "cockpit": {"Vorbau", "Lenker", "Griffe", "Steuersatz", "Schalthebel", "Bremsanlage", "Beleuchtung", "Display", "Zubehör", "Sonstige"}}
VIEWPOS = {"rear": ("xr", "yr"), "cockpit": ("xc", "yc")}
def view_check(o, cat):
    for v, (kx, ky) in VIEWPOS.items():
        if o.get(kx) is not None and cat not in VIEWCATS[v]: raise HTTPException(422, f"„{cat}“ kann in dieser Ansicht nicht platziert werden")
def equip_check(b, cat):
    for k, f, m in RULES:
        if k == cat and f(b): raise HTTPException(422, m)
def clean(t, body):
    o = {}
    for k, v in body.items():
        if k not in F[t]: continue
        if v == "": v = None
        if k in ("color", "color_hex") and v is not None and not re.fullmatch(r"#[0-9a-fA-F]{6}", str(v)): raise HTTPException(422, "Ungültige Farbe")
        if k in ("purchase_date", "installed", "removed", "date", "last_service", "archived_date") and v is not None:
            try: dt.date.fromisoformat(str(v))
            except ValueError: raise HTTPException(422, "Ungültiges Datum")
        if k == "interval_unit" and v is not None and v not in ("Tage", "Wochen", "Monate", "Jahre", "Kilometer"): raise HTTPException(422, "Ungültige Intervall-Einheit")
        if k == "warranty_unit" and v is not None and v not in ("Monate", "Jahre"): raise HTTPException(422, "Ungültige Einheit")
        if k == "motor_type" and v not in (None, "", "Mittelmotor", "Nabenmotor"): raise HTTPException(422, "Ungültiger Motortyp")
        if k in OPT and v is not None and v not in OPT[k]: raise HTTPException(422, "Ungültige Auswahl: " + k)
        if k == "component_ids":
            if isinstance(v, str): v = json.loads(v or "[]") if v else []
            if v is not None:
                if not isinstance(v, list) or not all(isinstance(i, int) and not isinstance(i, bool) for i in v): raise HTTPException(422, "Ungültige Komponentenauswahl")
                v = json.dumps(list(dict.fromkeys(v))) if v else None
        elif k == "checklist":
            if isinstance(v, str): v = json.loads(v or "{}") if v else {}
            if v is not None:
                if not isinstance(v, dict) or not all(isinstance(i, str) and re.fullmatch(r"[a-z0-9_]+\.[a-z0-9_]+", i) and x in ("ok", "no", "na") for i, x in v.items()): raise HTTPException(422, "Ungültige Checkliste")
                v = json.dumps(v) if v else None
        elif k == "props": v = json.dumps(v or {})
        elif k == "profile": v = json.dumps(v) if v is not None and not isinstance(v, str) else v
        elif v is not None and k in NUM:
            try: v = float(v)
            except ValueError: raise HTTPException(422, f"Ungültiger Wert für {k}")
        o[k] = v
    return o

# row: sqlite row -> dict, JSON columns (props, profile, checklist) parsed.
def row(r):
    d = dict(r)
    if "props" in d: d["props"] = json.loads(d["props"] or "{}")
    if "component_ids" in d:
        try: d["component_ids"] = json.loads(d["component_ids"]) if d["component_ids"] else []
        except ValueError: d["component_ids"] = []
    if "checklist" in d:
        try: d["checklist"] = json.loads(d["checklist"]) if d["checklist"] else None
        except ValueError: d["checklist"] = None
    if "profile" in d:
        try: d["profile"] = json.loads(d["profile"]) if d["profile"] else None
        except ValueError: d["profile"] = None
    return d

def one(c, q, a=()):
    r = c.execute(q, a).fetchall()
    return dict(r[0]) if r else None

def insert(c, t, o):
    cur = c.execute(f"insert into {t} ({','.join(o)}) values ({','.join('?'*len(o))})", list(o.values()))
    return cur.lastrowid

# ---- Due maintenance, warranty and inspection ----
def add_months(d, m):
    y, mo = divmod(d.month - 1 + m, 12); y += d.year
    return dt.date(y, mo + 1, min(d.day, calendar.monthrange(y, mo + 1)[1]))

def warranty(b, today=None):
    today = today or dt.date.today()
    if not b.get("purchase_date") or not b.get("warranty_value"): return None
    end = add_months(dt.date.fromisoformat(b["purchase_date"]), int(b["warranty_value"]) * (12 if b.get("warranty_unit") == "Jahre" else 1))
    left = (end - today).days
    return {"end": end.isoformat(), "days_left": left, "state": "expired" if left < 0 else "soon" if left <= 60 else "valid"}

# Inspection checklist intervals: group -> (months, km, label). Item ids look like "<group>.<name>".
INSPECT = {"monat": (1, 500, "Monatlich / 500 km"), "quartal": (3, 1500, "Quartalsweise / 1.500 km"),
           "halbjahr": (6, None, "Halbjährlich"), "jahr": (12, 5000, "Jährlich / 5.000 km")}

def inspection_due(c, bid, b, today):
    latest = {}
    for r in c.execute("select * from checks where bike_id=? order by date, id", (bid,)): latest[r["item_id"]] = r
    out = []
    for g, (months, ikm, label) in INSPECT.items():
        st, due_min, n_bad = "green", None, 0
        for iid, r in latest.items():
            if iid.split(".")[0] != g or not r["date"]: continue
            due = add_months(dt.date.fromisoformat(r["date"]), months); s = "green"
            if due < today: s = "red"
            elif (due - today).days <= min(30, max(3, (due - dt.date.fromisoformat(r["date"])).days * 0.1)): s = "yellow"
            if ikm and r["km"] is not None and b["km"] is not None:
                left = r["km"] + ikm - b["km"]
                if left <= 0: s = "red"
                elif left <= ikm * 0.1 and s == "green": s = "yellow"
            if s != "green": n_bad += 1
            if s == "red" or (s == "yellow" and st == "green"): st = s
            if due_min is None or due < due_min: due_min = due
        if due_min is not None:
            out.append({"id": f"i{g}", "kind": f"Inspektion: {label}", "component_id": None, "state": st, "due_date": due_min.isoformat(), "open_items": n_bad})
    return out

# ---- Wear limits as due items ----
# The wear item definitions (names, limits, direction, component property names) live in frontend/checklist.json.
_WEAR = []
def wear_defs():
    if not _WEAR:
        try:
            with open(os.path.join(os.path.dirname(__file__), "..", "frontend", "checklist.json"), encoding="utf-8") as f: _WEAR.extend(json.load(f).get("wear", []))
        except (OSError, ValueError): pass
    return _WEAR

def wear_num(v):
    """First number of a free-text measurement ("0,5 %", "1.200 km"); same rules as wearNum() in the frontend."""
    m = re.search(r"-?\d[\d.,]*", str(v if v is not None else "").strip())
    if not m: return None
    t = m.group(0)
    t = t.replace(".", "").replace(",", ".") if re.fullmatch(r"\d{1,3}(\.\d{3})+(,\d+)?", t) else t.replace(",", ".")
    try: return float(t)
    except ValueError: return None

def wear_due(c, bid):
    """One red item per wear item whose latest value of the current series reached its limit.
    The limit comes from the mapped component (property named in "lp") or the default limits."""
    b = row(c.execute("select * from bikes where id=?", (bid,)).fetchone())
    hidden = set((b.get("profile") or {}).get("wear_hidden") or [])
    out = []
    for w in wear_defs():
        if w["key"] in hidden or (w.get("ebike") and not b.get("ebike")): continue
        last = c.execute("select * from wear where bike_id=? and key=? and coalesce(archived,0)=0 order by date desc, id desc limit 1", (bid, w["key"])).fetchone()
        val = wear_num(last["value"]) if last else None
        if val is None: continue
        mp = c.execute("select component_id from wear_map where bike_id=? and key=?", (bid, w["key"])).fetchone()
        comp = c.execute("select * from components where id=? and archived=0", (mp["component_id"],)).fetchone() if mp else None
        lim = list(w.get("limits") or [])
        if comp:
            props = row(comp).get("props") or {}
            own = next((wear_num(props[n]) for n in w.get("lp", []) if wear_num(props.get(n)) is not None), None)
            if own is not None: lim = [own]
        if not lim: continue
        if (val <= max(lim)) if w.get("min") else (val >= min(lim)):
            out.append({"id": "w" + w["key"], "kind": "Verschleiß: " + w["name"], "component_id": comp["id"] if comp else None, "state": "red", "due_date": None})
    return out

# due_items: all maintenance/inspection items of a bike with state (ok/yellow/red).
def due_items(c, bid, today=None):
    today = today or dt.date.today()
    b = c.execute("select km,hours from bikes where id=?", (bid,)).fetchone()
    seen, out = set(), []
    for m in c.execute("select * from maintenance where bike_id=? and (interval_months or interval_km or interval_hours) order by date desc, id desc", (bid,)):
        key = (m["kind"], m["component_id"])
        if key in seen: continue
        seen.add(key); st = ["green"]; due = None
        def lvl(s):
            if s == "red" or (s == "yellow" and st[0] == "green"): st[0] = s
        if m["interval_months"] and m["date"]:
            due = add_months(dt.date.fromisoformat(m["date"]), int(m["interval_months"]))
            lvl("red" if due < today else "yellow" if (due - today).days <= 30 else "green")
        for ik, mk in (("interval_km", "km"), ("interval_hours", "hours")):
            if m[ik] and m[mk] is not None and b[mk] is not None:
                left = m[mk] + m[ik] - b[mk]
                lvl("red" if left <= 0 else "yellow" if left <= m[ik] * 0.1 else "green")
        out.append({"id": m["id"], "kind": m["kind"], "component_id": m["component_id"], "state": st[0], "due_date": due.isoformat() if due else None})
    out += inspection_due(c, bid, b, today)
    out += wear_due(c, bid)
    for k in c.execute("select * from components where bike_id=? and archived=0 and interval_value>0 and interval_unit is not null", (bid,)):
        st, due, dkm = "green", None, None
        if k["interval_unit"] == "Kilometer":
            if k["km"] is not None:
                dkm = (k["last_service_km"] or 0) + k["interval_value"]; left = dkm - k["km"]
                st = "red" if left <= 0 else "yellow" if left <= k["interval_value"] * 0.1 else "green"
        else:
            base = k["last_service"] or k["installed"]
            if base:
                b0 = dt.date.fromisoformat(base); v = int(k["interval_value"])
                due = {"Tage": lambda: b0 + dt.timedelta(days=v), "Wochen": lambda: b0 + dt.timedelta(weeks=v),
                       "Monate": lambda: add_months(b0, v), "Jahre": lambda: add_months(b0, 12 * v)}[k["interval_unit"]]()
                span = (due - b0).days
                st = "red" if due < today else "yellow" if (due - today).days <= min(30, max(3, span * 0.1)) else "green"
        if due or dkm is not None:
            out.append({"id": f"c{k['id']}", "kind": f"Intervall: {k['category']}", "component_id": k["id"], "state": st,
                        "due_date": due.isoformat() if due else None, "due_km": dkm})
    return out

def status(items):
    s = [i["state"] for i in items]
    return "red" if "red" in s else "yellow" if "yellow" in s else "green"

# ---- Bikes ----
@app.get("/api/bikes")
def bikes():
    c = db(); out = []
    for b in c.execute("select * from bikes order by id"):
        d = row(b); d["warranty"] = warranty(d); items = due_items(c, b["id"])
        d["status"] = "green" if d.get("archived") else status(items)
        d["open_maintenance"] = 0 if d.get("archived") else sum(i["state"] != "green" for i in items)
        d["component_count"] = c.execute("select count(*) from components where bike_id=? and archived=0", (b["id"],)).fetchone()[0]
        out.append(d)
    return out

@app.get("/api/stats")
def stats():
    bl = [b for b in bikes() if not b.get("archived")]  # archived bikes do not count
    pr = [b["price"] for b in bl if b["price"] is not None]; km = [b["km"] for b in bl if b["km"] is not None]
    parts = db().execute("select sum(price) from components where archived=0 and bike_id in (select id from bikes where coalesce(archived,0)=0)").fetchone()[0]
    return {"bikes": len(bl), "km": sum(km) if km else None,
            "open": sum(b["open_maintenance"] for b in bl), "value": sum(pr) if pr else None,
            "parts": parts, "total": ((sum(pr) if pr else 0) + (parts or 0)) or None}

@app.post("/api/bikes", status_code=201)
def bike_create(body: dict):
    o = clean("bikes", body)
    if not o.get("name"): raise HTTPException(422, "Name ist erforderlich")
    c = db(); i = insert(c, "bikes", o); c.commit(); return {"id": i}

@app.get("/api/bikes/{bid}")
def bike_get(bid: int):
    c = db(); b = c.execute("select * from bikes where id=?", (bid,)).fetchone()
    if not b: raise HTTPException(404, "Fahrrad nicht gefunden")
    comps = [row(r) for r in c.execute("select * from components where bike_id=? order by coalesce(installed,'') desc, id desc", (bid,))]
    mnt = [row(r) for r in c.execute("select * from maintenance where bike_id=? order by date desc, id desc", (bid,))]
    items = due_items(c, bid); cur = [x for x in comps if not x["archived"]]
    cost_m = sum(m["cost"] or 0 for m in mnt); cost_c = sum(x["price"] or 0 for x in comps)
    total = (b["price"] or 0) + cost_m + cost_c
    return {"bike": {**row(b), "warranty": warranty(row(b))}, "components": comps, "maintenance": mnt, "due": items, "status": status(items),
            "documents": [dict(r) for r in c.execute("select * from documents where bike_id=? order by id desc", (bid,))],
            "tool_links": [dict(r) for r in c.execute("select l.component_id, t.id as tool_id, t.name, t.archived from tool_links l join tools t on t.id=l.tool_id join components k on k.id=l.component_id where k.bike_id=? order by t.name", (bid,))],
            "checks": [dict(r) for r in c.execute("select * from checks where bike_id=? order by date desc, id desc limit 3000", (bid,))],
            "wear": [dict(r) for r in c.execute("select * from wear where bike_id=? order by date desc, id desc", (bid,))],
            "wear_map": [dict(r) for r in c.execute("select key, component_id from wear_map where bike_id=?", (bid,))],
            "totals": {"purchase": b["price"], "components": cost_c, "maintenance": cost_m, "total": total,
                       "per_km": round(total / b["km"], 2) if b["km"] else None,
                       "weight": sum(x["weight"] or 0 for x in cur) or None,
                       "parts_value": sum(x["price"] or 0 for x in cur) or None,
                       "value_total": ((b["price"] or 0) + sum(x["price"] or 0 for x in cur)) or None}}

@app.put("/api/bikes/{bid}")
def bike_update(bid: int, body: dict):
    o = clean("bikes", body); [o.pop(k, None) for k in ("image", "image_rear", "image_cockpit")]; o.pop("archived", None); o.pop("archived_date", None)  # archiving has its own endpoints
    if "name" in o and not o["name"]: raise HTTPException(422, "Name ist erforderlich")
    c = db(); old = one(c, "select * from bikes where id=?", (bid,))
    if not old: raise HTTPException(404, "Fahrrad nicht gefunden")
    new = {**old, **o}  # the changed equipment must not contradict installed parts
    for (cat,) in c.execute("select distinct category from components where bike_id=? and archived=0", (bid,)).fetchall():
        try: equip_check(new, cat)
        except HTTPException as e: raise HTTPException(422, f"{e.detail}. Die Komponente „{cat}“ ist noch verbaut – bitte zuerst archivieren oder löschen.")
    if o: c.execute(f"update bikes set {','.join(k+'=?' for k in o)} where id=?", [*o.values(), bid]); c.commit()
    return {"ok": True}

@app.post("/api/bikes/{bid}/archive")
def bike_archive(bid: int):
    c = db(); bike_row(c, bid)
    c.execute("update bikes set archived=1, archived_date=? where id=?", (dt.date.today().isoformat(), bid)); c.commit(); return {"ok": True}

@app.post("/api/bikes/{bid}/restore")
def bike_restore(bid: int):
    c = db(); bike_row(c, bid)
    c.execute("update bikes set archived=0, archived_date=NULL where id=?", (bid,)); c.commit(); return {"ok": True}

# ---- UI preferences (theme, accent, language, formats, currency, list view) ----
# Stored on the server so they are the same in every browser; the frontend keeps a localStorage copy for fast start.
PREFS = ("bl_theme", "bl_accent", "bl_lang", "bl_datefmt", "bl_numfmt", "bl_view", "bl_currency", "bl_views")

@app.get("/api/settings")
def settings_get():
    return {r["key"]: r["value"] for r in db().execute("select * from settings")}

@app.put("/api/settings")
def settings_put(body: dict):
    for k, v in body.items():
        if k not in PREFS or not isinstance(v, str) or len(v) > 40: raise HTTPException(422, "Ungültige Einstellung")
    c = db()
    for k, v in body.items(): c.execute("insert into settings (key, value) values (?,?) on conflict(key) do update set value=excluded.value", (k, v))
    c.commit(); return settings_get()

@app.delete("/api/bikes/{bid}", status_code=204)
def bike_delete(bid: int):
    c = db(); b = c.execute("select image, image_rear, image_cockpit from bikes where id=?", (bid,)).fetchone()
    for col in IMG_COLS.values():
        if b and b[col]:
            p = os.path.join(UP, os.path.basename(b[col]))
            if os.path.exists(p): os.remove(p)
    for d in c.execute("select stored from documents where bike_id=?", (bid,)).fetchall():
        p = os.path.join(DD, os.path.basename(d["stored"]))
        if os.path.exists(p): os.remove(p)
    c.execute("delete from bikes where id=?", (bid,)); c.commit()

# ---- Images and documents (uploads are checked by file signature, not by name) ----
MAGIC = {".png": b"\x89PNG", ".jpg": b"\xff\xd8", ".jpeg": b"\xff\xd8", ".webp": b"RIFF"}
# Own images of a bike: side view (also the preview), rear view and cockpit view.
IMG_COLS = {"side": "image", "rear": "image_rear", "cockpit": "image_cockpit"}
@app.post("/api/bikes/{bid}/image")
async def bike_image(bid: int, file: UploadFile = File(...), view: str = "side"):
    if view not in IMG_COLS: raise HTTPException(422, "Ungültige Ansicht")
    col = IMG_COLS[view]
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in MAGIC: raise HTTPException(415, "Nur JPG, PNG oder WEBP erlaubt")
    data = await file.read()
    if len(data) > 10_000_000: raise HTTPException(413, "Datei größer als 10 MB")
    if not data.startswith(MAGIC[ext]): raise HTTPException(415, "Dateiinhalt passt nicht zum Typ")
    c = db(); b = c.execute(f"select {col} from bikes where id=?", (bid,)).fetchone()
    if not b: raise HTTPException(404, "Fahrrad nicht gefunden")
    name = uuid.uuid4().hex + ext
    open(os.path.join(UP, name), "wb").write(data)
    if b[col]:
        old = os.path.join(UP, os.path.basename(b[col]))
        if os.path.exists(old): os.remove(old)
    c.execute(f"update bikes set {col}=? where id=?", (name, bid)); c.commit(); return {"image": name}

DOC_MAGIC = {**MAGIC, ".pdf": b"%PDF"}
DOC_CATS = ["Kaufbeleg", "Bedienungsanleitung", "Garantieunterlagen", "Rechnung", "Wartungsbeleg", "Sonstiges"]
@app.post("/api/bikes/{bid}/documents", status_code=201)
async def doc_upload(bid: int, file: UploadFile = File(...), category: str = Form("Sonstiges"), component_id: str = Form(""), maint_id: str = Form("")):
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in DOC_MAGIC: raise HTTPException(415, "Nur PDF, JPG, PNG oder WEBP erlaubt")
    if category not in DOC_CATS: raise HTTPException(422, "Ungültige Kategorie")
    data = await file.read()
    if len(data) > 20_000_000: raise HTTPException(413, "Datei größer als 20 MB")
    if not data.startswith(DOC_MAGIC[ext]): raise HTTPException(415, "Dateiinhalt passt nicht zum Typ")
    c = db()
    if not c.execute("select 1 from bikes where id=?", (bid,)).fetchone(): raise HTTPException(404, "Fahrrad nicht gefunden")
    if maint_id and not c.execute("select 1 from maintenance where id=? and bike_id=?", (maint_id, bid)).fetchone(): raise HTTPException(422, "Wartung gehört nicht zu diesem Fahrrad")
    stored = uuid.uuid4().hex + ext
    open(os.path.join(DD, stored), "wb").write(data)
    i = insert(c, "documents", {"bike_id": bid, "component_id": component_id or None, "maint_id": maint_id or None, "category": category,
        "name": os.path.basename(file.filename)[:200], "stored": stored, "size": len(data), "created": dt.date.today().isoformat()})
    c.commit(); return {"id": i}

# Bulk download: all documents of a bike (or the ids given) as one ZIP, sorted into folders by category.
@app.get("/api/bikes/{bid}/documents/zip")
def docs_zip(bid: int, ids: str = ""):
    c = db(); b = c.execute("select name from bikes where id=?", (bid,)).fetchone()
    if not b: raise HTTPException(404, "Fahrrad nicht gefunden")
    try: want = {int(x) for x in ids.split(",") if x}
    except ValueError: raise HTTPException(422, "Ungültige Auswahl")
    rows = [r for r in c.execute("select * from documents where bike_id=? order by category, id", (bid,)) if not want or r["id"] in want]
    if not rows: raise HTTPException(404, "Keine Dokumente ausgewählt")
    fd, path = tempfile.mkstemp(suffix=".zip", dir=DATA); os.close(fd)
    used = set()
    safe = lambda x: re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", x).strip(" .") or "Dokument"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for r in rows:
            src = os.path.join(DD, os.path.basename(r["stored"]))
            if not os.path.exists(src): continue
            base = safe(r["name"]); stem, ext = os.path.splitext(base); n = 1; arc = f"{safe(r['category'])}/{base}"
            while arc.lower() in used: n += 1; arc = f"{safe(r['category'])}/{stem} ({n}){ext}"
            used.add(arc.lower()); z.write(src, arc)
    name = safe(b["name"])
    return FileResponse(path, filename=f"{name}-Dokumente-{dt.date.today().isoformat()}.zip", media_type="application/zip", background=BackgroundTask(os.remove, path))

@app.get("/api/documents/{did}/download")
def doc_download(did: int):
    d = db().execute("select * from documents where id=?", (did,)).fetchone()
    p = os.path.join(DD, os.path.basename(d["stored"])) if d else None
    if not d or not os.path.exists(p): raise HTTPException(404, "Dokument nicht gefunden")
    return FileResponse(p, filename=d["name"])

@app.delete("/api/documents/{did}", status_code=204)
def doc_delete(did: int):
    c = db(); d = c.execute("select stored from documents where id=?", (did,)).fetchone()
    if d:
        p = os.path.join(DD, os.path.basename(d["stored"]))
        if os.path.exists(p): os.remove(p)
        c.execute("delete from documents where id=?", (did,)); c.commit()

@app.delete("/api/bikes/{bid}/image", status_code=204)
def bike_image_delete(bid: int, view: str = "side"):
    if view not in IMG_COLS: raise HTTPException(422, "Ungültige Ansicht")
    col = IMG_COLS[view]
    c = db(); b = c.execute(f"select {col} from bikes where id=?", (bid,)).fetchone()
    if not b: raise HTTPException(404, "Fahrrad nicht gefunden")
    if b[col]:
        p = os.path.join(UP, os.path.basename(b[col]))
        if os.path.exists(p): os.remove(p)
    c.execute(f"update bikes set {col}=NULL where id=?", (bid,)); c.commit()

# ---- Components ----
# current: the installed (not archived) component of a single-instance category.
def current(c, bid, cat):
    return c.execute("select id from components where bike_id=? and category=? and archived=0", (bid, cat)).fetchone()

@app.post("/api/components", status_code=201)
def comp_create(body: dict):
    o = clean("components", body)
    if not o.get("bike_id") or not o.get("category"): raise HTTPException(422, "bike_id und Kategorie erforderlich")
    o["archived"] = 0; c = db()
    bk = one(c, "select * from bikes where id=?", (o["bike_id"],))
    if not bk: raise HTTPException(404, "Fahrrad nicht gefunden")
    equip_check(bk, o["category"]); view_check(o, o["category"])
    if o["category"] not in MULTI and current(c, o["bike_id"], o["category"]):
        raise HTTPException(409, "Für diese Position ist bereits eine Komponente verbaut. Bitte „Tauschen“ verwenden.")
    if not o.get("installed"): o["installed"] = dt.date.today().isoformat()
    i = insert(c, "components", o); c.commit(); return {"id": i}

@app.put("/api/components/{cid}")
def comp_update(cid: int, body: dict):
    c = db(); r = c.execute("select archived, category, xr, yr, xc, yc from components where id=?", (cid,)).fetchone()
    if not r: raise HTTPException(404, "Komponente nicht gefunden")
    if r["archived"]: raise HTTPException(409, "Archivierte Komponenten sind schreibgeschützt")
    o = clean("components", body)
    for k in ("bike_id", "archived", "removed"): o.pop(k, None)
    view_check({**dict(r), **o}, o.get("category") or r["category"])
    if o: c.execute(f"update components set {','.join(k+'=?' for k in o)} where id=?", [*o.values(), cid]); c.commit()
    return {"ok": True}

@app.post("/api/components/{cid}/archive")
def comp_archive(cid: int, body: dict | None = None):
    c = db(); r = c.execute("select * from components where id=?", (cid,)).fetchone()
    if not r: raise HTTPException(404, "Komponente nicht gefunden")
    c.execute("update components set archived=1, removed=?, x=NULL, y=NULL, xr=NULL, yr=NULL, xc=NULL, yc=NULL where id=? and archived=0",
              ((body or {}).get("removed") or dt.date.today().isoformat(), cid)); c.commit(); return {"ok": True}

@app.post("/api/components/{cid}/replace", status_code=201)
def comp_replace(cid: int, body: dict):
    c = db(); old = c.execute("select * from components where id=?", (cid,)).fetchone()
    if not old or old["archived"]: raise HTTPException(409, "Nur aktuell verbaute Komponenten können getauscht werden")
    o = clean("components", body); day = o.get("installed") or dt.date.today().isoformat()
    o.update(bike_id=old["bike_id"], category=old["category"], x=old["x"], y=old["y"], xr=old["xr"], yr=old["yr"], xc=old["xc"], yc=old["yc"], archived=0, installed=day)
    if "color" not in o: o["color"] = old["color"]
    c.execute("update components set archived=1, removed=?, x=NULL, y=NULL, xr=NULL, yr=NULL, xc=NULL, yc=NULL where id=?", (day, cid))
    i = insert(c, "components", o)
    c.execute("insert into tool_links (tool_id, component_id) select tool_id, ? from tool_links where component_id=?", (i, cid))
    c.execute("update wear set archived=1, archived_date=? where component_id=? and coalesce(archived,0)=0", (dt.date.today().isoformat(), cid))  # old series is closed
    c.execute("update wear_map set component_id=? where component_id=?", (i, cid))  # wear mapping follows the new component (new measurement series); tool links are copied on replacement
    c.commit(); return {"id": i}

@app.delete("/api/components/{cid}", status_code=204)
def comp_delete(cid: int):
    c = db(); c.execute("update wear set component_id=NULL where component_id=?", (cid,)); c.execute("delete from wear_map where component_id=?", (cid,))
    c.execute("delete from components where id=?", (cid,)); c.commit()

# ---- Stock (spare parts) ----
COND = ("Neu", "Gut", "Gebraucht", "Verschlissen", "Defekt")
COPY = ("category", "manufacturer", "model", "kind", "part_no", "serial", "price", "purchase_date", "weight", "url", "comment")

def stock_check(o, new):
    if new and not o.get("category"): raise HTTPException(422, "Kategorie ist erforderlich")
    if new and o.get("quantity") is None: o["quantity"] = 1
    q = o.get("quantity")
    if q is not None and (q < 0 or q != int(q)): raise HTTPException(422, "Ungültige Menge")
    if o.get("condition") and o["condition"] not in COND: raise HTTPException(422, "Ungültiger Zustand")

@app.get("/api/stock")
def stock_list():
    return [row(r) for r in db().execute("select * from stock order by category, id").fetchall()]

@app.post("/api/stock", status_code=201)
def stock_create(body: dict):
    o = clean("stock", body); stock_check(o, True); o["created"] = dt.date.today().isoformat()
    c = db(); i = insert(c, "stock", o); c.commit(); return {"id": i}

@app.put("/api/stock/{sid}")
def stock_update(sid: int, body: dict):
    o = clean("stock", body); o.pop("category", None); stock_check(o, False); c = db()
    if not one(c, "select id from stock where id=?", (sid,)): raise HTTPException(404, "Lagerteil nicht gefunden")
    if o: c.execute(f"update stock set {','.join(k+'=?' for k in o)} where id=?", [*o.values(), sid]); c.commit()
    return {"ok": True}

@app.delete("/api/stock/{sid}", status_code=204)
def stock_delete(sid: int):
    c = db(); c.execute("delete from stock where id=?", (sid,)); c.commit()

@app.post("/api/stock/{sid}/install", status_code=201)
def stock_install(sid: int, body: dict):
    c = db(); s = one(c, "select * from stock where id=?", (sid,))
    if not s: raise HTTPException(404, "Lagerteil nicht gefunden")
    bid = body.get("bike_id")
    if not bid or not one(c, "select id from bikes where id=?", (bid,)): raise HTTPException(404, "Fahrrad nicht gefunden")
    comp = {k: s[k] for k in COPY}; comp.update(props=json.loads(s["props"] or "{}"), bike_id=bid, installed=body.get("installed") or None)
    cur = None if s["category"] in MULTI else one(c, "select id from components where bike_id=? and category=? and archived=0", (bid, s["category"]))
    r = comp_replace(cur["id"], comp) if cur else comp_create(comp)  # replacing archives the old part
    if (s["quantity"] or 0) > 1: c.execute("update stock set quantity=quantity-1 where id=?", (sid,))
    else: c.execute("delete from stock where id=?", (sid,))
    c.commit(); return r

@app.post("/api/components/{cid}/to-stock", status_code=201)
def comp_to_stock(cid: int):
    c = db(); k = one(c, "select * from components where id=?", (cid,))
    if not k: raise HTTPException(404, "Komponente nicht gefunden")
    today = dt.date.today().isoformat()
    o = {f: k[f] for f in COPY}; o.update(props=k["props"], quantity=1, condition="Gebraucht", created=today)
    i = insert(c, "stock", o)
    if not k["archived"]: c.execute("update components set archived=1, removed=?, x=NULL, y=NULL, xr=NULL, yr=NULL, xc=NULL, yc=NULL where id=?", (today, cid))
    c.commit(); return {"id": i}

# ---- Maintenance log ----
def ck_sync(c, mid):
    """Checklist items marked as done in a maintenance entry are mirrored as inspection entries (inspection tab)."""
    m = c.execute("select m.*, b.km as bike_km from maintenance m join bikes b on b.id=m.bike_id where m.id=?", (mid,)).fetchone()
    c.execute("delete from checks where maint_id=?", (mid,))
    if not m or not m["checklist"]: return
    for iid, st in json.loads(m["checklist"]).items():
        if st == "ok":
            insert(c, "checks", {"bike_id": m["bike_id"], "item_id": iid, "date": m["date"], "km": m["km"] if m["km"] is not None else m["bike_km"], "maint_id": mid})

# Keep component_id (first component, used by the due logic) in line with component_ids; only components of the bike are allowed.
def mnt_comps(c, bid, o):
    if "component_ids" not in o: return
    ids = json.loads(o["component_ids"]) if o["component_ids"] else []
    ok = {r[0] for r in c.execute("select id from components where bike_id=?", (bid,))}
    if any(i not in ok for i in ids): raise HTTPException(422, "Komponente gehört nicht zu diesem Fahrrad")
    o["component_id"] = ids[0] if ids else None
# A service resets the maintenance interval of its components (date and mileage of the last service).
def mnt_service(c, mid):
    m = c.execute("select * from maintenance where id=?", (mid,)).fetchone()
    if not m or m["kind"] != "Service": return
    ids = json.loads(m["component_ids"]) if m["component_ids"] else ([int(m["component_id"])] if m["component_id"] else [])
    for i in ids:
        k = c.execute("select last_service from components where id=? and archived=0", (i,)).fetchone()
        if k and (not k["last_service"] or k["last_service"] <= m["date"]):
            c.execute("update components set last_service=?, last_service_km=coalesce(?, last_service_km) where id=?", (m["date"], m["km"], i))

@app.post("/api/maintenance", status_code=201)
def mnt_create(body: dict):
    o = clean("maintenance", body)
    if not o.get("bike_id") or not o.get("date"): raise HTTPException(422, "Datum ist erforderlich")
    c = db(); mnt_comps(c, o["bike_id"], o); i = insert(c, "maintenance", o); ck_sync(c, i); mnt_service(c, i); c.commit(); return {"id": i}

@app.put("/api/maintenance/{mid}")
def mnt_update(mid: int, body: dict):
    o = clean("maintenance", body); o.pop("bike_id", None); c = db()
    old = c.execute("select bike_id from maintenance where id=?", (mid,)).fetchone()
    if not old: raise HTTPException(404, "Wartung nicht gefunden")
    mnt_comps(c, old["bike_id"], o)
    if o: c.execute(f"update maintenance set {','.join(k+'=?' for k in o)} where id=?", [*o.values(), mid]); ck_sync(c, mid); mnt_service(c, mid); c.commit()
    return {"ok": True}

@app.delete("/api/maintenance/{mid}", status_code=204)
def mnt_delete(mid: int):
    c = db(); c.execute("delete from checks where maint_id=?", (mid,)); c.execute("update documents set maint_id=NULL where maint_id=?", (mid,)); c.execute("delete from maintenance where id=?", (mid,)); c.commit()

# ---- Inspection checks and wear log ----
def bike_row(c, bid):
    b = c.execute("select * from bikes where id=?", (bid,)).fetchone()
    if not b: raise HTTPException(404, "Fahrrad nicht gefunden")
    return b

@app.post("/api/bikes/{bid}/checks", status_code=201)
def checks_add(bid: int, body: dict):
    c = db(); b = bike_row(c, bid)
    ids = body.get("item_ids") or ([body["item_id"]] if body.get("item_id") else [])
    if not ids or not all(isinstance(i, str) and re.fullmatch(r"[a-z0-9_]+\.[a-z0-9_]+", i) for i in ids): raise HTTPException(422, "Ungültige Punkte")
    o = clean("checks", {"date": body.get("date"), "km": body.get("km"), "note": body.get("note")})
    day = o.get("date") or dt.date.today().isoformat(); km = o["km"] if o.get("km") is not None else b["km"]
    out = [insert(c, "checks", {"bike_id": bid, "item_id": i, "date": day, "km": km, "note": o.get("note")}) for i in ids]
    c.commit(); return {"ids": out}

@app.delete("/api/checks/{cid}", status_code=204)
def check_delete(cid: int):
    c = db(); c.execute("delete from checks where id=?", (cid,)); c.commit()

@app.post("/api/bikes/{bid}/wear", status_code=201)
def wear_add(bid: int, body: dict):
    c = db(); b = bike_row(c, bid); o = clean("wear", body)
    if not o.get("key"): raise HTTPException(422, "Messwert ist erforderlich")
    if o.get("value") is None and not o.get("note"): raise HTTPException(422, "Bitte einen Wert eintragen")
    o["bike_id"] = bid; o["date"] = o.get("date") or dt.date.today().isoformat()
    if o.get("km") is None: o["km"] = b["km"]
    o["component_id"] = (c.execute("select component_id from wear_map where bike_id=? and key=?", (bid, o["key"])).fetchone() or [None])[0]
    i = insert(c, "wear", o); c.commit(); return {"id": i}

@app.post("/api/bikes/{bid}/wear/archive")
def wear_archive(bid: int, body: dict):
    """Close the current measurement series of one wear item (e.g. after replacing a brake pad); a new series starts with the next entry."""
    c = db(); bike_row(c, bid); key = body.get("key")
    if not isinstance(key, str) or not re.fullmatch(r"[a-z0-9_]{1,40}", key): raise HTTPException(422, "Ungültiger Messwert")
    n = c.execute("select count(*) from wear where bike_id=? and key=? and coalesce(archived,0)=0", (bid, key)).fetchone()[0]
    if not n: raise HTTPException(422, "Kein aktueller Verlauf zum Archivieren")  # validate before writing
    c.execute("update wear set archived=1, archived_date=? where bike_id=? and key=? and coalesce(archived,0)=0", (dt.date.today().isoformat(), bid, key))
    c.commit(); return {"archived": n}

@app.put("/api/bikes/{bid}/wear-map")
def wear_map_set(bid: int, body: dict):
    """Map a wear-log item (e.g. "kette") to a component installed on the bike, or clear the mapping."""
    c = db(); bike_row(c, bid); key = body.get("key"); cid = body.get("component_id")
    if not isinstance(key, str) or not re.fullmatch(r"[a-z0-9_]{1,40}", key): raise HTTPException(422, "Ungültiger Messwert")
    if cid in (None, ""): cid = None
    else:
        try: cid = int(cid)
        except (TypeError, ValueError): raise HTTPException(422, "Ungültige Komponente")
        if not c.execute("select 1 from components where id=? and bike_id=?", (cid, bid)).fetchone(): raise HTTPException(422, "Komponente gehört nicht zu diesem Fahrrad")
    if cid is not None and c.execute("select 1 from wear_map where bike_id=? and component_id=? and key<>?", (bid, cid, key)).fetchone():
        raise HTTPException(422, "Diese Komponente ist bereits einem anderen Bauteil zugeordnet")
    c.execute("delete from wear_map where bike_id=? and key=?", (bid, key))  # write only after validation (an early write would keep the SQLite lock on error)
    if cid is not None:
        c.execute("insert into wear_map (bike_id, key, component_id) values (?,?,?)", (bid, key, cid))
        c.execute("update wear set component_id=? where bike_id=? and key=? and component_id is null", (cid, bid, key))  # bisherige Einträge ohne Zuordnung übernehmen
    c.commit(); return {"ok": True}

@app.delete("/api/wear/{wid}", status_code=204)
def wear_delete(wid: int):
    c = db(); c.execute("delete from wear where id=?", (wid,)); c.commit()

# ---- Tool stock ----
def tool_or_404(c, tid):
    t = c.execute("select * from tools where id=?", (tid,)).fetchone()
    if not t: raise HTTPException(404, "Werkzeug nicht gefunden")
    return t

def tool_dict(c, t):
    d = row(t)
    d["components"] = [dict(r) for r in c.execute(
        "select k.id, k.category, k.manufacturer, k.model, k.archived, k.bike_id, b.name as bike_name from tool_links l join components k on k.id=l.component_id join bikes b on b.id=k.bike_id where l.tool_id=? order by b.name, k.category", (t["id"],))]
    return d

@app.get("/api/tools")
def tools_list():
    c = db(); return [tool_dict(c, t) for t in c.execute("select * from tools order by archived, lower(name), id")]

@app.get("/api/components/current")
def components_current():
    return [dict(r) for r in db().execute("select k.id, k.category, k.manufacturer, k.model, k.bike_id, b.name as bike_name from components k join bikes b on b.id=k.bike_id where k.archived=0 order by b.name, k.category")]

@app.post("/api/tools", status_code=201)
def tool_create(body: dict):
    o = clean("tools", body)
    if not o.get("name"): raise HTTPException(422, "Name ist erforderlich")
    for k in ("archived", "archived_date", "archive_reason", "receipt", "receipt_name"): o.pop(k, None)
    o["created"] = dt.date.today().isoformat(); o["archived"] = 0
    c = db(); i = insert(c, "tools", o); c.commit(); return {"id": i}

@app.get("/api/tools/{tid}")
def tool_get(tid: int):
    c = db(); return tool_dict(c, tool_or_404(c, tid))

@app.put("/api/tools/{tid}")
def tool_update(tid: int, body: dict):
    c = db(); tool_or_404(c, tid); o = clean("tools", body)
    for k in ("archived", "archived_date", "archive_reason", "receipt", "receipt_name", "created"): o.pop(k, None)
    if "name" in o and not o["name"]: raise HTTPException(422, "Name ist erforderlich")
    if o: c.execute(f"update tools set {','.join(k+'=?' for k in o)} where id=?", [*o.values(), tid]); c.commit()
    return {"ok": True}

def tool_receipt_remove(c, t):
    if t["receipt"]:
        p = os.path.join(DD, os.path.basename(t["receipt"]))
        if os.path.exists(p): os.remove(p)

@app.delete("/api/tools/{tid}", status_code=204)
def tool_delete(tid: int):
    c = db(); t = tool_or_404(c, tid); tool_receipt_remove(c, t)
    c.execute("delete from tools where id=?", (tid,)); c.commit()

@app.post("/api/tools/{tid}/archive")
def tool_archive(tid: int, body: dict | None = None):
    c = db(); tool_or_404(c, tid); b = body or {}
    reason = (str(b.get("reason") or "").strip() or None)
    c.execute("update tools set archived=1, archived_date=?, archive_reason=? where id=?", (dt.date.today().isoformat(), reason and reason[:300], tid)); c.commit()
    return {"ok": True}

@app.post("/api/tools/{tid}/restore")
def tool_restore(tid: int):
    c = db(); tool_or_404(c, tid)
    c.execute("update tools set archived=0, archived_date=NULL, archive_reason=NULL where id=?", (tid,)); c.commit()
    return {"ok": True}

def set_links(c, tool_ids=None, comp_ids=None, tid=None, cid=None):
    if tid is not None:
        ids = {int(i) for i in comp_ids}
        if ids and len(c.execute(f"select id from components where id in ({','.join('?'*len(ids))})", list(ids)).fetchall()) != len(ids): raise HTTPException(422, "Unbekannte Komponente")
        c.execute("delete from tool_links where tool_id=?", (tid,))
        for i in ids: c.execute("insert into tool_links (tool_id, component_id) values (?,?)", (tid, i))
    else:
        ids = {int(i) for i in tool_ids}
        if ids and len(c.execute(f"select id from tools where id in ({','.join('?'*len(ids))})", list(ids)).fetchall()) != len(ids): raise HTTPException(422, "Unbekanntes Werkzeug")
        c.execute("delete from tool_links where component_id=?", (cid,))
        for i in ids: c.execute("insert into tool_links (tool_id, component_id) values (?,?)", (i, cid))
    c.commit()

@app.put("/api/tools/{tid}/components")
def tool_set_components(tid: int, body: dict):
    c = db(); tool_or_404(c, tid)
    try: set_links(c, comp_ids=body.get("component_ids") or [], tid=tid)
    except (TypeError, ValueError): raise HTTPException(422, "Ungültige Auswahl")
    return {"ok": True}

@app.put("/api/components/{cid}/tools")
def component_set_tools(cid: int, body: dict):
    c = db()
    if not c.execute("select 1 from components where id=?", (cid,)).fetchone(): raise HTTPException(404, "Komponente nicht gefunden")
    try: set_links(c, tool_ids=body.get("tool_ids") or [], cid=cid)
    except (TypeError, ValueError): raise HTTPException(422, "Ungültige Auswahl")
    return {"ok": True}

@app.post("/api/tools/{tid}/receipt", status_code=201)
async def tool_receipt_upload(tid: int, file: UploadFile = File(...)):
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in DOC_MAGIC: raise HTTPException(415, "Nur PDF, JPG, PNG oder WEBP erlaubt")
    data = await file.read()
    if len(data) > 20_000_000: raise HTTPException(413, "Datei größer als 20 MB")
    if not data.startswith(DOC_MAGIC[ext]): raise HTTPException(415, "Dateiinhalt passt nicht zum Typ")
    c = db(); t = tool_or_404(c, tid); tool_receipt_remove(c, t)
    stored = uuid.uuid4().hex + ext; open(os.path.join(DD, stored), "wb").write(data)
    c.execute("update tools set receipt=?, receipt_name=? where id=?", (stored, os.path.basename(file.filename)[:200], tid)); c.commit()
    return {"ok": True}

@app.get("/api/tools/{tid}/receipt")
def tool_receipt_get(tid: int):
    t = db().execute("select * from tools where id=?", (tid,)).fetchone()
    p = os.path.join(DD, os.path.basename(t["receipt"])) if t and t["receipt"] else None
    if not p or not os.path.exists(p): raise HTTPException(404, "Kaufbeleg nicht gefunden")
    return FileResponse(p, filename=t["receipt_name"])

@app.delete("/api/tools/{tid}/receipt", status_code=204)
def tool_receipt_delete(tid: int):
    c = db(); t = tool_or_404(c, tid); tool_receipt_remove(c, t)
    c.execute("update tools set receipt=NULL, receipt_name=NULL where id=?", (tid,)); c.commit()

# ---- Backup: export / import (ZIP with manifest.json, data.json and the uploaded files) ----
EXPORT_FORMAT, EXPORT_VERSION = "bikelog-export", 1
BIKE_CHILDREN = ("components", "maintenance", "checks", "wear", "wear_map", "documents")
MAX_FILE, MAX_JSON, MAX_TOTAL = 25_000_000, 100_000_000, 2_000_000_000

def build_export(c, bike_ids=None):
    """Collect the data to export. bike_ids=None exports everything (incl. stock and all tools); otherwise only the
    given bikes with their children and the tools assigned to their components."""
    bikes = [row(r) for r in c.execute("select * from bikes order by id") if bike_ids is None or r["id"] in bike_ids]
    ids = [b["id"] for b in bikes]; q = ",".join("?" * len(ids)); data = {"bikes": bikes}
    for t in BIKE_CHILDREN:
        data[t] = [row(r) for r in c.execute(f"select * from {t} where bike_id in ({q}) order by id", ids)] if ids else []
    cids = [x["id"] for x in data["components"]]
    data["tool_links"] = [dict(r) for r in c.execute(f"select tool_id, component_id from tool_links where component_id in ({','.join('?' * len(cids))})", cids)] if cids else []
    tools = [row(r) for r in c.execute("select * from tools order by id")]
    if bike_ids is not None:
        used = {l["tool_id"] for l in data["tool_links"]}; tools = [t for t in tools if t["id"] in used]
    data["tools"] = tools
    data["stock"] = [row(r) for r in c.execute("select * from stock order by id")] if bike_ids is None else []
    return data

def write_export_zip(c, bike_ids, path):
    data = build_export(c, bike_ids)
    files = [("files/uploads/", UP, b[col]) for b in data["bikes"] for col in IMG_COLS.values() if b.get(col)]
    files += [("files/docs/", DD, d["stored"]) for d in data["documents"] if d.get("stored")]
    files += [("files/docs/", DD, t["receipt"]) for t in data["tools"] if t.get("receipt")]
    manifest = {"format": EXPORT_FORMAT, "format_version": EXPORT_VERSION, "app_version": VERSION, "created": dt.datetime.now().isoformat(timespec="seconds"),
                "scope": "all" if bike_ids is None else "bikes", "counts": {k: len(v) for k, v in data.items()}}
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
        z.writestr("data.json", json.dumps(data, ensure_ascii=False, default=str))
        for prefix, folder, name in files:
            p = os.path.join(folder, os.path.basename(name))
            if os.path.isfile(p): z.write(p, prefix + os.path.basename(name))
    return manifest

def zip_read(zf, name, limit):
    """Read one entry with a hard size limit (protects against zip bombs with false size headers)."""
    with zf.open(name) as f: b = f.read(limit + 1)
    if len(b) > limit: raise HTTPException(413, "Die Importdatei enthält zu große Dateien")
    return b

def open_package(upload):
    """Open and validate an uploaded export ZIP; returns (zipfile, manifest, data)."""
    try: zf = zipfile.ZipFile(upload)
    except zipfile.BadZipFile: raise HTTPException(422, "Keine gültige ZIP-Datei")
    infos = zf.infolist()
    if len(infos) > 50_000 or sum(i.file_size for i in infos) > MAX_TOTAL: raise HTTPException(413, "Die Importdatei ist zu groß")
    for i in infos:
        parts = i.filename.replace("\\", "/").split("/")
        if i.filename.startswith("/") or ".." in parts: raise HTTPException(422, "Ungültiger Dateipfad in der ZIP-Datei")
    names = {i.filename for i in infos}
    if "manifest.json" not in names or "data.json" not in names: raise HTTPException(422, "Keine BikeLog-Exportdatei")
    try:
        manifest = json.loads(zip_read(zf, "manifest.json", 1_000_000)); data = json.loads(zip_read(zf, "data.json", MAX_JSON))
    except ValueError: raise HTTPException(422, "Die Exportdatei ist beschädigt")
    if not isinstance(manifest, dict) or manifest.get("format") != EXPORT_FORMAT: raise HTTPException(422, "Keine BikeLog-Exportdatei")
    if not isinstance(manifest.get("format_version"), int) or manifest["format_version"] > EXPORT_VERSION:
        raise HTTPException(422, "Die Exportdatei stammt aus einer neueren BikeLog-Version. Bitte BikeLog aktualisieren.")
    if not isinstance(data, dict) or not all(isinstance(data.get(t, []), list) and all(isinstance(r, dict) for r in data.get(t, [])) for t in (*F, "tool_links")):
        raise HTTPException(422, "Die Exportdatei ist beschädigt")
    return zf, manifest, data

def package_summary(manifest, data):
    return {"created": manifest.get("created"), "app_version": manifest.get("app_version"), "scope": manifest.get("scope"),
            "bikes": [{"name": b.get("name"), "manufacturer": b.get("manufacturer"), "model": b.get("model"), "type": b.get("type")} for b in data.get("bikes", [])],
            "counts": {t: len(data.get(t, [])) for t in ("bikes", "components", "maintenance", "wear", "documents", "tools", "stock")}}

def import_package(c, zf, data, mode):
    """Import into the database in ONE transaction. All ids are renumbered; references are remapped.
    mode 'add' keeps existing data, 'replace' deletes all bikes, tools and stock first."""
    names = {i.filename for i in zf.infolist()}; written, old_files = [], []
    def save_file(name, folder, magic):
        if not isinstance(name, str) or not name: return None
        base = os.path.basename(name); ext = os.path.splitext(base)[1].lower(); zp = ("files/uploads/" if folder == UP else "files/docs/") + base
        if ext not in magic or zp not in names: return None
        b = zip_read(zf, zp, MAX_FILE)
        if not b.startswith(magic[ext]): return None
        stored = uuid.uuid4().hex + ext; p = os.path.join(folder, stored)
        with open(p, "wb") as f: f.write(b)
        written.append(p); return stored
    try:
        if mode == "replace":
            old_files += [os.path.join(UP, os.path.basename(r[0])) for col in IMG_COLS.values() for r in c.execute(f"select {col} from bikes where {col} is not null")]
            old_files += [os.path.join(DD, os.path.basename(r[0])) for r in c.execute("select stored from documents")]
            old_files += [os.path.join(DD, os.path.basename(r[0])) for r in c.execute("select receipt from tools where receipt is not null")]
            for t in ("bikes", "tools", "stock"): c.execute(f"delete from {t}")
        def iid(v):  # reference ids may be stored as text in older databases
            try: return int(v)
            except (TypeError, ValueError): return None
        for t, ren in RENAMED.items():  # export files of older versions use the old column names
            for r in data.get(t, []):
                for old, new in ren.items():
                    if old in r and new not in r: r[new] = r.pop(old)
        M = {t: {} for t in F}; n = dict.fromkeys(("bikes", "components", "maintenance", "wear", "documents", "tools", "stock"), 0)
        def put(t, r, **over):
            o = clean(t, r); o.update(over); i = insert(c, t, o)
            if iid(r.get("id")) is not None: M[t][iid(r["id"])] = i
            if t in n: n[t] += 1
            return i
        for r in data.get("bikes", []):
            if not clean("bikes", r).get("name"): raise HTTPException(422, "Ein Fahrrad in der Exportdatei hat keinen Namen")
            put("bikes", r, **{col: save_file(r.get(col), UP, MAGIC) for col in IMG_COLS.values()})
        mb = lambda r: M["bikes"].get(iid(r.get("bike_id")))
        for r in data.get("components", []):
            if mb(r): put("components", r, bike_id=mb(r))
        mc = lambda v: M["components"].get(iid(v))
        for r in data.get("maintenance", []):
            if mb(r): put("maintenance", r, bike_id=mb(r), component_id=mc(r.get("component_id")), component_ids=json.dumps([x for x in (mc(i) for i in (r.get("component_ids") or []) if isinstance(i, (int, float, str))) if x]) or None)
        for r in data.get("checks", []):
            if mb(r): put("checks", r, bike_id=mb(r), maint_id=M["maintenance"].get(iid(r.get("maint_id"))))
        for r in data.get("wear", []):
            if mb(r): put("wear", r, bike_id=mb(r), component_id=mc(r.get("component_id")))
        for r in data.get("wear_map", []):
            if mb(r) and mc(r.get("component_id")): put("wear_map", r, bike_id=mb(r), component_id=mc(r.get("component_id")))
        for r in data.get("documents", []):
            if not mb(r): continue
            stored = save_file(r.get("stored"), DD, DOC_MAGIC)
            if stored: put("documents", r, bike_id=mb(r), component_id=mc(r.get("component_id")), maint_id=M["maintenance"].get(iid(r.get("maint_id"))), stored=stored)
        for r in data.get("tools", []):
            if not clean("tools", r).get("name"): raise HTTPException(422, "Ein Werkzeug in der Exportdatei hat keinen Namen")
            rec = save_file(r.get("receipt"), DD, DOC_MAGIC)
            put("tools", r, receipt=rec, receipt_name=r.get("receipt_name") if rec else None)
        for l in data.get("tool_links", []):
            t, k = M["tools"].get(iid(l.get("tool_id"))), mc(l.get("component_id"))
            if t and k: c.execute("insert or ignore into tool_links (tool_id, component_id) values (?,?)", (t, k))
        for r in data.get("stock", []): put("stock", r)
        c.commit()
    except HTTPException:
        c.rollback(); [os.path.exists(p) and os.remove(p) for p in written]; raise
    except Exception:
        c.rollback(); [os.path.exists(p) and os.remove(p) for p in written]
        raise HTTPException(422, "Die Exportdatei ist beschädigt oder unvollständig")
    for p in old_files:
        if os.path.isfile(p): os.remove(p)
    return n

@app.get("/api/export")
def export_get(bikes: str = ""):
    ids = None
    if bikes:
        try: ids = {int(x) for x in bikes.split(",") if x}
        except ValueError: raise HTTPException(422, "Ungültige Fahrrad-Auswahl")
    fd, path = tempfile.mkstemp(suffix=".zip", dir=DATA); os.close(fd)
    write_export_zip(db(), ids, path)
    return FileResponse(path, filename=f"bikelog-export-{dt.date.today().isoformat()}.zip", media_type="application/zip", background=BackgroundTask(os.remove, path))

@app.post("/api/import/preview")
async def import_preview(file: UploadFile = File(...)):
    zf, manifest, data = open_package(file.file)
    return package_summary(manifest, data)

@app.post("/api/import")
async def import_run(file: UploadFile = File(...), mode: str = Form("add")):
    if mode not in ("add", "replace"): raise HTTPException(422, "Ungültiger Modus")
    zf, manifest, data = open_package(file.file)
    return {"imported": import_package(db(), zf, data, mode)}

# ---- PDF handout of a bike: picture with numbered markers + component list ----
# The browser draws the picture (bike artwork + numbered points) and sends it as PNG together with the component ids in
# marker order; the server assembles the PDF with reportlab (installed via requirements.txt).
# Texts of both PDFs are German source texts translated with the same engine as the UI (frontend/i18n/<lang>.json),
# so a new language only needs its JSON file. Number/date/currency format come from the browser settings.
I18N_DIR = os.path.join(os.path.dirname(__file__), "..", "frontend", "i18n")
_I18N = {}
def i18n_data(lang):
    """Language file as dict (empty for German/unknown languages). Only codes listed in languages.json are accepted."""
    if lang in _I18N: return _I18N[lang]
    data = {}
    try:
        with open(os.path.join(I18N_DIR, "languages.json"), encoding="utf-8") as f: codes = [x["code"] for x in json.load(f)]
        if lang in codes and lang != "de":
            with open(os.path.join(I18N_DIR, lang + ".json"), encoding="utf-8") as f: data = json.load(f)
    except (OSError, ValueError, KeyError, TypeError): pass
    _I18N[lang] = data
    return data

def make_tr(lang):
    """Python twin of tr() in frontend/js/core.js: exact text, regex patterns ($1, $t1, $u2), ' · ' / ' – ' parts, '(…)' and 'label: value'."""
    d = i18n_data(lang); S = d.get("strings", {}); U = d.get("units", {}); P = []
    for p in d.get("patterns", []):
        try: P.append((re.compile(p["match"]), p["text"]))
        except re.error: pass
    if not S and not P: return lambda t: t
    def tr(t):
        if not isinstance(t, str) or not t: return t
        if t in S: return S[t]
        for rx, txt in P:
            m = rx.search(t)
            if m:
                def rep(x):
                    v = m.group(int(x.group(2))) if int(x.group(2)) <= (m.re.groups) and m.group(int(x.group(2))) else ""
                    return tr(v) if x.group(1) == "t" else U.get(v, v) if x.group(1) == "u" else v
                return re.sub(r"\$([tu]?)(\d)", rep, txt)
        for sep in (" · ", " – "):
            if sep in t:
                r = sep.join(tr(x) for x in t.split(sep))
                if r != t: return r
        m = re.match(r"^(.+?) \(([^()]*)\)$", t)
        if m:
            a, b = tr(m.group(1)), tr(m.group(2))
            if a != m.group(1) or b != m.group(2): return f"{a} ({b})"
        m = re.match(r"^([^:]{2,40}): (.+)$", t)
        if m:
            a, b = tr(m.group(1)), tr(m.group(2))
            if a != m.group(1) or b != m.group(2): return f"{a}: {b}"
        return t
    return tr

class PdfCtx:
    """Language, number, date and currency settings of one PDF request (sent by the browser) plus escaping helpers."""
    def __init__(self, body):
        from xml.sax.saxutils import escape
        lang = body.get("lang") if isinstance(body.get("lang"), str) else "de"
        self.tr = make_tr(lang)
        meta = i18n_data(lang).get("meta", {})
        nf = body.get("numfmt") if body.get("numfmt") in ("de", "us") else meta.get("numberFormat", "de")
        df = body.get("datefmt") if isinstance(body.get("datefmt"), str) and re.fullmatch(r"(DD|MM|YYYY)([./-])(DD|MM|YYYY)\2(DD|MM|YYYY)", body.get("datefmt")) else "DD.MM.YYYY"
        sym = body.get("currency") if isinstance(body.get("currency"), str) and 0 < len(body["currency"]) <= 4 else "€"
        self.us, self.df, self.sym = nf == "us", df, sym
        # built-in PDF fonts support Latin-1/Windows-1252 only: other characters become "?"
        self.lat = lambda t: str(t).encode("cp1252", "replace").decode("cp1252")
        self.esc = lambda t: escape(self.lat(t))
        self.t = lambda t: self.tr(t)
        self.te = lambda t: self.esc(self.tr(t))
    def date(self, d):
        if not d: return ""
        x = dt.date.fromisoformat(d)
        return re.sub(r"YYYY|MM|DD", lambda m: {"YYYY": f"{x.year:04d}", "MM": f"{x.month:02d}", "DD": f"{x.day:02d}"}[m.group()], self.df)
    def num(self, v, unit="", dec=None):
        t = f"{v:,.{dec}f}" if dec is not None else f"{int(v):,}" if float(v).is_integer() else f"{v:,.2f}".rstrip("0").rstrip(".")
        if not self.us: t = t.replace(",", "X").replace(".", ",").replace("X", ".")
        return t + (" " + unit if unit else "")
    def money(self, v):
        t = self.num(v, dec=2)
        return self.sym + t if self.us else t + " " + self.sym
    def label(self, t):
        """Translated label; '(€)' in the German source becomes the chosen currency symbol."""
        return self.tr(t).replace("(€)", f"({self.sym})")

@app.post("/api/bikes/{bid}/export-pdf")
def bike_pdf(bid: int, body: dict):
    try:
        import base64, io
        from xml.sax.saxutils import escape
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.units import mm
        from reportlab.lib import colors
        from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
        from reportlab.lib.utils import ImageReader
        from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Image
    except ImportError: raise HTTPException(501, "PDF-Export nicht verfügbar: Python-Paket „reportlab“ fehlt")
    c = db(); b = bike_row(c, bid); X = PdfCtx(body); T, TE = X.t, X.te
    # One PNG per view (side, rear, cockpit); older clients send a single "image" for the side view.
    items = body.get("images") if isinstance(body.get("images"), list) else [{"view": "side", "image": body.get("image")}]
    pics = {}
    for it in items:
        uri = it.get("image") if isinstance(it, dict) else None
        if not isinstance(it, dict) or it.get("view") not in ("side", "rear", "cockpit") or not isinstance(uri, str) or not uri.startswith("data:image/png;base64,"): raise HTTPException(422, "Ungültiges Bild")
        try: png = base64.b64decode(uri.split(",", 1)[1], validate=True)
        except ValueError: raise HTTPException(422, "Ungültiges Bild")
        if len(png) > 15_000_000 or not png.startswith(b"\x89PNG"): raise HTTPException(422, "Ungültiges Bild")
        pics[it["view"]] = png
    if not pics: raise HTTPException(422, "Ungültiges Bild")
    ids = body.get("numbers") or []
    if not isinstance(ids, list) or not all(isinstance(i, int) for i in ids): raise HTTPException(422, "Ungültige Nummerierung")
    comps = {r["id"]: row(r) for r in c.execute("select * from components where bike_id=? and archived=0 order by id", (bid,))}
    order = [i for i in dict.fromkeys(ids) if i in comps]; rest = [i for i in comps if i not in order]
    lat, esc, fdate = X.lat, X.esc, X.date
    st = getSampleStyleSheet(); cell = ParagraphStyle("cell", parent=st["BodyText"], fontSize=9, leading=11)
    out = io.BytesIO(); doc = SimpleDocTemplate(out, pagesize=A4, leftMargin=15*mm, rightMargin=15*mm, topMargin=15*mm, bottomMargin=15*mm, title=lat(b["name"]))
    sub = " · ".join(x for x in [b["manufacturer"], b["model"], T(b["type"]) if b["type"] else "", (T("E-Bike") + (f" ({T(b['motor_type'])})" if b["motor_type"] else "")) if b["ebike"] else None] if x)
    flow = [Paragraph(esc(b["name"]), st["Title"]), Paragraph(esc(sub), st["Normal"]), Paragraph(f"{TE('Komponentenübersicht')} · {TE('Erstellt am')} {fdate(dt.date.today().isoformat())}", st["Normal"]), Spacer(1, 8)]
    cap = ParagraphStyle("cap", parent=cell, alignment=1, textColor=colors.grey)
    def block(view, wmm):  # caption (only with several views) + picture of the given width
        iw, ih = ImageReader(io.BytesIO(pics[view])).getSize(); w = wmm * mm
        return ([Paragraph(TE({"side": "Seitenansicht", "rear": "Heckansicht", "cockpit": "Cockpit"}[view]), cap)] if len(pics) > 1 else []) + [Image(io.BytesIO(pics[view]), width=w, height=w * ih / iw)]
    if "side" in pics: flow += [*block("side", 180), Spacer(1, 8)]
    extra = [v for v in ("rear", "cockpit") if v in pics]  # rear (portrait) and cockpit (landscape) side by side below the side view
    if extra:
        two = len(extra) == 2; cw = {"rear": 66 if two else 180, "cockpit": 114 if two else 180}; iw_ = {"rear": 58 if two else 80, "cockpit": 108 if two else 150}
        vt = Table([[block(v, iw_[v]) for v in extra]], colWidths=[cw[v] * mm for v in extra])
        vt.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("ALIGN", (0, 0), (-1, -1), "CENTER")]))
        flow += [vt, Spacer(1, 10)]
    def details(k):
        d = []
        if k["installed"]: d.append(f"{T('Eingebaut')}: {fdate(k['installed'])}")
        if k["weight"]: d.append(f"{T('Gewicht')}: {X.num(k['weight'], 'g')}")
        d += [f"{X.label(p)}: {T(v) if isinstance(v, str) else v}" for p, v in (k.get("props") or {}).items()]
        return esc("; ".join(d))
    nm = lambda k: esc(" ".join(x for x in [k["manufacturer"], k["model"]] if x) or T("ohne Bezeichnung"))
    rows = [[Paragraph(f"<b>{TE(h)}</b>", cell) for h in ("Nr.", "Komponente", "Bezeichnung", "Details")]]
    for n, i in enumerate(order, 1): k = comps[i]; rows.append([Paragraph(str(n), cell), Paragraph(TE(k["category"]), cell), Paragraph(nm(k), cell), Paragraph(details(k), cell)])
    for i in rest: k = comps[i]; rows.append([Paragraph("–", cell), Paragraph(TE(k["category"]), cell), Paragraph(nm(k), cell), Paragraph(details(k), cell)])
    t = Table(rows, colWidths=[12*mm, 38*mm, 55*mm, 75*mm], repeatRows=1)
    t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#bbbbbb")), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eeeeee")), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    flow.append(t)
    if rest: flow += [Spacer(1, 4), Paragraph(f"– = {TE('Nicht auf dem Bild platziert')}", cell)]
    foot = lambda cv, d: (cv.setFont("Helvetica", 8), cv.setFillColor(colors.grey), cv.drawString(15*mm, 8*mm, "BikeLog"), cv.drawRightString(195*mm, 8*mm, str(d.page)))
    doc.build(flow, onFirstPage=foot, onLaterPages=foot)
    slug = re.sub(r"[^A-Za-z0-9]+", "-", lat(b["name"])).strip("-") or "bike"
    return Response(out.getvalue(), media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="bikelog-{slug}.pdf"'})

# ---- PDF of the maintenance log (single entries, a selection or all) ----
_CLNAMES = {}
def checklist_names():
    if not _CLNAMES:
        try:
            with open(os.path.join(os.path.dirname(__file__), "..", "frontend", "checklist.json"), encoding="utf-8") as f: d = json.load(f)
            for g in d.get("rhythm", []):
                for i in g["items"]: _CLNAMES[i["id"]] = i["name"]
        except (OSError, ValueError): pass
    return _CLNAMES

@app.post("/api/bikes/{bid}/maintenance-pdf")
def maintenance_pdf(bid: int, body: dict):
    try:
        import io
        from xml.sax.saxutils import escape
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.units import mm
        from reportlab.lib import colors
        from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
        from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether
    except ImportError: raise HTTPException(501, "PDF-Export nicht verfügbar: Python-Paket „reportlab“ fehlt")
    c = db(); b = bike_row(c, bid); X = PdfCtx(body); T, TE = X.t, X.te
    ids = body.get("ids") or []
    if not isinstance(ids, list) or not all(isinstance(i, int) and not isinstance(i, bool) for i in ids): raise HTTPException(422, "Ungültige Auswahl")
    ms = [row(r) for r in c.execute("select * from maintenance where bike_id=? order by date desc, id desc", (bid,))]
    if ids: ms = [m for m in ms if m["id"] in set(ids)]
    if ids and not ms: raise HTTPException(404, "Keine Wartung gefunden")
    comps = {int(r["id"]): r for r in c.execute("select id, category, manufacturer, model from components where bike_id=?", (bid,))}
    names = checklist_names()
    lat, esc, fdate = X.lat, X.esc, X.date
    num = lambda v, u="": X.money(v) if u == " €" else X.num(v, u.strip())
    st = getSampleStyleSheet(); cell = ParagraphStyle("cell", parent=st["BodyText"], fontSize=9, leading=11)
    head = ParagraphStyle("mh", parent=st["Heading3"], spaceBefore=10, spaceAfter=3)
    out = io.BytesIO(); doc = SimpleDocTemplate(out, pagesize=A4, leftMargin=15*mm, rightMargin=15*mm, topMargin=15*mm, bottomMargin=15*mm, title=lat(b["name"]))
    sub = " · ".join(x for x in [b["manufacturer"], b["model"], T(b["type"]) if b["type"] else ""] if x)
    flow = [Paragraph(esc(b["name"]), st["Title"]), Paragraph(esc(sub), st["Normal"]), Paragraph(f"{TE('Wartungsprotokoll')} · {TE('Erstellt am')} {fdate(dt.date.today().isoformat())}", st["Normal"]), Spacer(1, 6)]
    if not ms: flow.append(Paragraph(TE("Keine Wartungen vorhanden."), st["Normal"]))
    for m in ms:
        cids = m.get("component_ids") or ([int(m["component_id"])] if m.get("component_id") else [])
        cn = [" ".join(x for x in [T(comps[i]["category"]), comps[i]["manufacturer"], comps[i]["model"]] if x) for i in cids if i in comps]
        kind = T(m["kind"]) if m["kind"] else ""
        facts = [(T("Komponenten"), ", ".join(cn)), (T("Kilometerstand"), num(m["km"], " km") if m["km"] is not None else ""), (T("Betriebsstunden"), num(m["hours"], " h") if m["hours"] is not None else ""),
                 (T("Notiz"), m["description"]), (T("Ersatzteile"), m["parts"]), (T("Arbeitszeit"), num(m["labor_h"], " h") if m["labor_h"] is not None else ""), (T("Kosten"), num(m["cost"], " €") if m["cost"] is not None else "")]
        rows = [[Paragraph(f"<b>{esc(k)}</b>", cell), Paragraph(esc(v).replace("\n", "<br/>"), cell)] for k, v in facts if v]
        ck = m.get("checklist") or {}
        for key, lab in (("ok", "Erledigt"), ("no", "Nicht erledigt"), ("na", "Nicht zutreffend")):
            items = [T(names.get(i, i)) for i, s in ck.items() if s == key]
            if items: rows.append([Paragraph(f"<b>{TE(lab)} ({len(items)})</b>", cell), Paragraph(esc("; ".join(items)), cell)])
        blk = [Paragraph(f"{fdate(m['date'])} · {esc(kind)}", head)]
        if rows:
            t = Table(rows, colWidths=[38*mm, 142*mm])
            t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#bbbbbb")), ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#eeeeee")), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
            blk.append(t)
        flow.append(KeepTogether(blk) if len(rows) < 8 else blk[0]); 
        if len(rows) >= 8: flow.append(blk[1])
    if ms:
        tot = sum(m["cost"] or 0 for m in ms)
        flow += [Spacer(1, 10), Paragraph(f"<b>{TE('Einträge')}:</b> {len(ms)} · <b>{TE('Summe Kosten')}:</b> {num(tot, ' €')}", st["Normal"])]
    foot = lambda cv, d: (cv.setFont("Helvetica", 8), cv.setFillColor(colors.grey), cv.drawString(15*mm, 8*mm, "BikeLog"), cv.drawRightString(195*mm, 8*mm, str(d.page)))
    doc.build(flow, onFirstPage=foot, onLaterPages=foot)
    slug = re.sub(r"[^A-Za-z0-9]+", "-", lat(b["name"])).strip("-") or "bike"
    return Response(out.getvalue(), media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="wartungen-{slug}.pdf"'})

# ---- Static files (must stay last: "/" is a catch-all mount) ----
app.mount("/files", StaticFiles(directory=UP), name="files")
app.mount("/", StaticFiles(directory=os.path.join(os.path.dirname(__file__), "..", "frontend"), html=True), name="ui")
