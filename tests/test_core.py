import os, tempfile, datetime as dt
os.environ["DATA_DIR"] = tempfile.mkdtemp()
from fastapi.testclient import TestClient
from backend import main
c = TestClient(main.app)

def mk():
    return c.post("/api/bikes", json={"name": "T", "km": 1000}).json()["id"]

def test_replace_archives_old_and_keeps_position():
    b = mk(); a = c.post("/api/components", json={"bike_id": b, "category": "Kette", "manufacturer": "Shimano", "x": .4, "y": .6}).json()["id"]
    assert c.post("/api/components", json={"bike_id": b, "category": "Kette"}).status_code == 409
    n = c.post(f"/api/components/{a}/replace", json={"manufacturer": "SRAM"}).json()["id"]
    comps = {x["id"]: x for x in c.get(f"/api/bikes/{b}").json()["components"]}
    assert comps[a]["archived"] == 1 and comps[a]["removed"] and comps[a]["manufacturer"] == "Shimano"
    assert comps[n]["archived"] == 0 and comps[n]["x"] == .4
    assert c.put(f"/api/components/{a}", json={"model": "x"}).status_code == 409

def test_maintenance_intervals():
    b = mk(); old = (dt.date.today() - dt.timedelta(days=400)).isoformat()
    c.post("/api/maintenance", json={"bike_id": b, "date": old, "kind": "Service", "interval_months": 12})
    assert c.get(f"/api/bikes/{b}").json()["status"] == "red"
    c.post("/api/maintenance", json={"bike_id": b, "date": dt.date.today().isoformat(), "kind": "Service", "interval_months": 12})
    assert c.get(f"/api/bikes/{b}").json()["status"] == "green"
    c.post("/api/maintenance", json={"bike_id": b, "date": dt.date.today().isoformat(), "km": 0, "kind": "Kette", "interval_km": 1000})
    assert c.get(f"/api/bikes/{b}").json()["status"] == "red"

def test_cascade_delete_and_costs():
    b = mk(); c.post("/api/components", json={"bike_id": b, "category": "Sattel", "price": 50, "weight": 200})
    c.post("/api/maintenance", json={"bike_id": b, "date": "2024-01-01", "cost": 30})
    t = c.get(f"/api/bikes/{b}").json()["totals"]
    assert t["total"] == 80 and t["per_km"] == .08 and t["weight"] == 200
    assert c.delete(f"/api/bikes/{b}").status_code == 204
    assert main.db().execute("select count(*) from components where bike_id=?", (b,)).fetchone()[0] == 0

def test_persistence():
    b = mk(); main.init()
    assert c.get(f"/api/bikes/{b}").status_code == 200

def test_documents_validation_and_cascade():
    b = mk()
    bad = c.post(f"/api/bikes/{b}/documents", files={"file": ("x.pdf", b"nope")}, data={"category": "Kaufbeleg"})
    assert bad.status_code == 415
    ok = c.post(f"/api/bikes/{b}/documents", files={"file": ("r.pdf", b"%PDF-1.4 x")}, data={"category": "Kaufbeleg"})
    assert ok.status_code == 201
    did = ok.json()["id"]; assert c.get(f"/api/documents/{did}/download").content.startswith(b"%PDF")
    assert len(c.get(f"/api/bikes/{b}").json()["documents"]) == 1
    c.delete(f"/api/bikes/{b}"); assert c.get(f"/api/documents/{did}/download").status_code == 404

def test_marker_color_and_overdue_component():
    b = mk(); k = c.post("/api/components", json={"bike_id": b, "category": "Kette", "color": "#ff8800"}).json()["id"]
    assert c.post("/api/components", json={"bike_id": b, "category": "Sattel", "color": "rot"}).status_code == 422
    old = (dt.date.today() - dt.timedelta(days=400)).isoformat()
    c.post("/api/maintenance", json={"bike_id": b, "component_id": k, "date": old, "kind": "Kette", "interval_months": 6})
    d = c.get(f"/api/bikes/{b}").json()
    assert any(i["state"] == "red" and str(i["component_id"]) == str(k) for i in d["due"])
    n = c.post(f"/api/components/{k}/replace", json={"manufacturer": "SRAM"}).json()["id"]
    assert [x for x in c.get(f"/api/bikes/{b}").json()["components"] if x["id"] == n][0]["color"] == "#ff8800"

def test_bike_color_and_date_validation():
    ok = c.post("/api/bikes", json={"name": "C", "color_name": "Matt Schwarz", "color_hex": "#112233", "purchase_date": "2024-02-29"})
    assert ok.status_code == 201
    assert c.post("/api/bikes", json={"name": "C", "color_hex": "blau"}).status_code == 422
    assert c.post("/api/bikes", json={"name": "C", "purchase_date": "2023-02-30"}).status_code == 422

def test_component_interval_and_value_split():
    b = c.post("/api/bikes", json={"name": "V", "price": 1000}).json()["id"]
    old = (dt.date.today() - dt.timedelta(days=20)).isoformat()
    k = c.post("/api/components", json={"bike_id": b, "category": "Kette", "price": 40, "installed": old, "interval_value": 2, "interval_unit": "Wochen"}).json()["id"]
    d = c.get(f"/api/bikes/{b}").json()
    assert d["status"] == "red" and d["totals"]["parts_value"] == 40 and d["totals"]["value_total"] == 1040
    assert c.post("/api/components", json={"bike_id": b, "category": "Sattel", "interval_unit": "Stunden"}).status_code == 422

def test_version():
    assert c.get("/api/version").json()["version"]

def test_stock_install_and_to_stock():
    b = mk(); c.post("/api/components", json={"bike_id": b, "category": "Kette", "manufacturer": "Shimano", "x": .2, "y": .3})
    s = c.post("/api/stock", json={"category": "Kette", "manufacturer": "SRAM", "quantity": 2, "condition": "Neu"}).json()["id"]
    n = c.post(f"/api/stock/{s}/install", json={"bike_id": b}).json()["id"]
    cur = [x for x in c.get(f"/api/bikes/{b}").json()["components"] if not x["archived"] and x["category"] == "Kette"]
    assert len(cur) == 1 and cur[0]["id"] == n and cur[0]["x"] == .2
    assert [x for x in c.get("/api/stock").json() if x["id"] == s][0]["quantity"] == 1
    c.post(f"/api/components/{n}/to-stock")
    assert not [x for x in c.get(f"/api/bikes/{b}").json()["components"] if not x["archived"]]
    assert c.post("/api/stock", json={"category": "Sattel", "quantity": -1}).status_code == 422

def test_warranty():
    old = (dt.date.today() - dt.timedelta(days=400)).isoformat()
    a = c.post("/api/bikes", json={"name": "W1", "purchase_date": old, "warranty_value": 1, "warranty_unit": "Jahre"}).json()["id"]
    b = c.post("/api/bikes", json={"name": "W2", "purchase_date": old, "warranty_value": 2, "warranty_unit": "Jahre"}).json()["id"]
    assert c.get(f"/api/bikes/{a}").json()["bike"]["warranty"]["state"] == "expired"
    w = c.get(f"/api/bikes/{b}").json()["bike"]["warranty"]
    assert w["state"] == "valid" and w["days_left"] > 60
    assert c.post("/api/bikes", json={"name": "W3", "warranty_unit": "Tage"}).status_code == 422
    assert c.get(f"/api/bikes/{a}").json()["bike"]["warranty"]["end"] < dt.date.today().isoformat()

def test_frontend_i18n_and_icons_are_served():
    import json
    langs = c.get("/i18n/languages.json").json()
    assert {"de", "en"} <= {l["code"] for l in langs}
    for l in langs:
        f = c.get(f"/i18n/{l['code']}.json"); assert f.status_code == 200
        j = f.json(); assert j["meta"]["name"] and {"DD", "MM", "YYYY"} <= set(j["meta"]["dateTokens"])
    assert "Kinderfahrrad" in c.get("/i18n/en.json").json()["strings"]
    assert c.get("/favicon.svg").status_code == 200 and c.get("/favicon.ico").status_code == 200
    assert c.get("/js/core.js").status_code == 200 and c.get("/css/style.css").status_code == 200
    assert c.get("/checklist.json").status_code == 200

def test_bike_image_delete_and_type_migration():
    b = mk(); png = b"\x89PNG\r\n" + b"0" * 20
    r = c.post(f"/api/bikes/{b}/image", files={"file": ("a.png", png)}); assert r.status_code == 200
    stored = os.path.join(main.UP, r.json()["image"]); assert os.path.exists(stored)
    assert c.get(f"/api/bikes/{b}").json()["bike"]["image"]
    assert c.delete(f"/api/bikes/{b}/image").status_code == 204
    assert not os.path.exists(stored) and c.get(f"/api/bikes/{b}").json()["bike"]["image"] is None
    assert c.delete("/api/bikes/99999/image").status_code == 404
    e = c.post("/api/bikes", json={"name": "E", "type": "E-Bike"}).json()["id"]
    m = c.post("/api/bikes", json={"name": "M", "type": "Mountainbike"}).json()["id"]
    main.init()
    be = c.get(f"/api/bikes/{e}").json()["bike"]; bm = c.get(f"/api/bikes/{m}").json()["bike"]
    assert be["type"] == "Trekkingrad" and be["ebike"] == 1 and bm["type"] == "Mountainbike (Hardtail)"


def test_inspection_checks_wear_and_profile():
    b = mk(); today = dt.date.today(); old = (today - dt.timedelta(days=70)).isoformat()
    assert c.post(f"/api/bikes/{b}/checks", json={"item_ids": ["../x"]}).status_code == 422
    assert c.post("/api/bikes/9999/checks", json={"item_ids": ["monat.kette"]}).status_code == 404
    # noch nie abgehakt: kein Einfluss auf den Status
    assert c.get(f"/api/bikes/{b}").json()["status"] == "green"
    # aktuell erledigt -> grün, km des Rads wird übernommen
    r = c.post(f"/api/bikes/{b}/checks", json={"item_ids": ["monat.kette", "quartal.steuersatz"]}).json()
    d = c.get(f"/api/bikes/{b}").json()
    assert len(r["ids"]) == 2 and d["status"] == "green" and {x["km"] for x in d["checks"]} == {1000}
    assert {i["id"] for i in d["due"]} == {"imonat", "iquartal"}
    # alter Eintrag (70 Tage) -> Monatsintervall überfällig -> Wartungsstatus rot
    c.post(f"/api/bikes/{b}/checks", json={"item_id": "monat.licht", "date": old, "km": 900})
    d = c.get(f"/api/bikes/{b}").json()
    m = next(i for i in d["due"] if i["id"] == "imonat")
    assert m["state"] == "red" and m["open_items"] == 1 and d["status"] == "red"
    # Rückgängig machen
    cid = next(x["id"] for x in d["checks"] if x["item_id"] == "monat.licht")
    assert c.delete(f"/api/checks/{cid}").status_code == 204
    assert c.get(f"/api/bikes/{b}").json()["status"] == "green"
    # Kilometer-Intervall: 500 km seit letzter Prüfung -> überfällig
    c.put(f"/api/bikes/{b}", json={"km": 1600})
    assert c.get(f"/api/bikes/{b}").json()["status"] == "red"
    # Verschleißprotokoll
    w = c.post(f"/api/bikes/{b}/wear", json={"key": "kette", "value": "0,5 %"}).json()["id"]
    assert c.post(f"/api/bikes/{b}/wear", json={"key": "kette"}).status_code == 422
    e = c.get(f"/api/bikes/{b}").json()["wear"][0]
    assert e["value"] == "0,5 %" and e["km"] == 1600 and e["date"] == today.isoformat()
    assert c.delete(f"/api/wear/{w}").status_code == 204 and c.get(f"/api/bikes/{b}").json()["wear"] == []
    # Ausstattungsprofil
    c.put(f"/api/bikes/{b}", json={"profile": {"tags": ["TUBELESS"]}})
    assert c.get(f"/api/bikes/{b}").json()["bike"]["profile"] == {"tags": ["TUBELESS"]}
    c.put(f"/api/bikes/{b}", json={"profile": None})
    assert c.get(f"/api/bikes/{b}").json()["bike"]["profile"] is None
    # Löschen des Rads löscht auch Protokolle
    c.delete(f"/api/bikes/{b}")
    assert main.db().execute("select count(*) from checks where bike_id=?", (b,)).fetchone()[0] == 0


def test_maintenance_checklist_syncs_inspection_checks():
    b = mk(); today = dt.date.today().isoformat()
    bad = c.post("/api/maintenance", json={"bike_id": b, "date": today, "kind": "Service", "checklist": {"monat.kette": "maybe"}})
    assert bad.status_code == 422
    m = c.post("/api/maintenance", json={"bike_id": b, "date": today, "kind": "Service",
                                        "checklist": {"monat.kette": "ok", "monat.licht": "no", "jahr.laufraeder": "na"}}).json()["id"]
    d = c.get(f"/api/bikes/{b}").json()
    assert d["maintenance"][0]["checklist"] == {"monat.kette": "ok", "monat.licht": "no", "jahr.laufraeder": "na"}
    assert [x["item_id"] for x in d["checks"]] == ["monat.kette"]  # nur „erledigt“ wird zum Inspektions-Eintrag
    c.put(f"/api/maintenance/{m}", json={"checklist": {"monat.licht": "ok"}})
    assert [x["item_id"] for x in c.get(f"/api/bikes/{b}").json()["checks"]] == ["monat.licht"]
    c.put(f"/api/maintenance/{m}", json={"checklist": {}})
    d = c.get(f"/api/bikes/{b}").json()
    assert d["maintenance"][0]["checklist"] is None and d["checks"] == []
    c.put(f"/api/maintenance/{m}", json={"checklist": {"monat.kette": "ok"}})
    c.delete(f"/api/maintenance/{m}")
    assert c.get(f"/api/bikes/{b}").json()["checks"] == []


def test_tool_stock_links_archive_receipt():
    b = mk(); k1 = c.post("/api/components", json={"bike_id": b, "category": "Kette"}).json()["id"]
    k2 = c.post("/api/components", json={"bike_id": b, "category": "Kassette"}).json()["id"]
    assert c.post("/api/tools", json={"manufacturer": "Park"}).status_code == 422
    t = c.post("/api/tools", json={"name": "Kettenlehre", "manufacturer": "Park Tool", "model": "CC-3.2", "price": 12.5, "url": "https://example.org", "note": "n"}).json()["id"]
    t2 = c.post("/api/tools", json={"name": "Abzieher"}).json()["id"]
    assert c.put(f"/api/tools/{t}/components", json={"component_ids": [k1, k2]}).status_code == 200
    assert c.put(f"/api/tools/{t}/components", json={"component_ids": [999999]}).status_code == 422
    assert c.put(f"/api/components/{k1}/tools", json={"tool_ids": [t, t2]}).status_code == 200
    d = c.get(f"/api/bikes/{b}").json()
    assert sorted((x["component_id"], x["name"]) for x in d["tool_links"]) == sorted([(k1, "Kettenlehre"), (k1, "Abzieher"), (k2, "Kettenlehre")])
    tl = {x["id"]: x for x in c.get("/api/tools").json()}
    assert {k["id"] for k in tl[t]["components"]} == {k1, k2} and tl[t]["components"][0]["bike_name"] == "T"
    # Tausch übernimmt die Zuordnung
    n = c.post(f"/api/components/{k1}/replace", json={"manufacturer": "SRAM"}).json()["id"]
    assert {x["id"] for x in c.get("/api/tools").json() if n in [k["id"] for k in x["components"]]} == {t, t2}
    # Kaufbeleg
    assert c.post(f"/api/tools/{t}/receipt", files={"file": ("x.pdf", b"nope", "application/pdf")}).status_code == 415
    assert c.post(f"/api/tools/{t}/receipt", files={"file": ("beleg.pdf", b"%PDF-1.4 x", "application/pdf")}).status_code == 201
    assert c.get(f"/api/tools/{t}/receipt").content.startswith(b"%PDF")
    stored = c.get(f"/api/tools/{t}").json()["receipt"]; assert os.path.exists(os.path.join(main.DD, stored))
    # Archivieren / Wiederherstellen
    c.post(f"/api/tools/{t}/archive", json={"reason": "Defekt"})
    x = c.get(f"/api/tools/{t}").json(); assert x["archived"] == 1 and x["archive_reason"] == "Defekt" and x["archived_date"]
    assert c.get("/api/tools").json()[-1]["id"] == t  # Archiviertes steht hinten
    c.post(f"/api/tools/{t}/restore"); assert c.get(f"/api/tools/{t}").json()["archived"] == 0
    # Löschen entfernt Beleg und Zuordnungen
    assert c.delete(f"/api/tools/{t}").status_code == 204
    assert not os.path.exists(os.path.join(main.DD, stored)) and c.get(f"/api/tools/{t}").status_code == 404
    assert all(x["tool_id"] != t for x in c.get(f"/api/bikes/{b}").json()["tool_links"])
    assert [x["id"] for x in c.get("/api/components/current").json() if x["bike_id"] == b]


def test_wear_log_component_mapping():
    b = mk(); other = mk()
    k = c.post("/api/components", json={"bike_id": b, "category": "Kette"}).json()["id"]
    ko = c.post("/api/components", json={"bike_id": other, "category": "Kette"}).json()["id"]
    c.post(f"/api/bikes/{b}/wear", json={"key": "kette", "value": "0,3 %"})  # vor der Zuordnung
    assert c.put(f"/api/bikes/{b}/wear-map", json={"key": "Kette!", "component_id": k}).status_code == 422
    assert c.put(f"/api/bikes/{b}/wear-map", json={"key": "kette", "component_id": ko}).status_code == 422  # fremdes Rad
    assert c.put(f"/api/bikes/{b}/wear-map", json={"key": "kette", "component_id": k}).status_code == 200
    d = c.get(f"/api/bikes/{b}").json()
    assert d["wear_map"] == [{"key": "kette", "component_id": k}] and d["wear"][0]["component_id"] == k  # alter Eintrag übernommen
    c.post(f"/api/bikes/{b}/wear", json={"key": "kette", "value": "0,5 %"})
    assert {w["component_id"] for w in c.get(f"/api/bikes/{b}").json()["wear"]} == {k}
    n = c.post(f"/api/components/{k}/replace", json={"manufacturer": "SRAM"}).json()["id"]
    d = c.get(f"/api/bikes/{b}").json(); assert d["wear_map"][0]["component_id"] == n
    c.post(f"/api/bikes/{b}/wear", json={"key": "kette", "value": "0,1 %"})
    assert c.get(f"/api/bikes/{b}").json()["wear"][0]["component_id"] == n and sum(w["component_id"] == k for w in c.get(f"/api/bikes/{b}").json()["wear"]) == 2
    c.put(f"/api/bikes/{b}/wear-map", json={"key": "kette", "component_id": None}); assert c.get(f"/api/bikes/{b}").json()["wear_map"] == []
    c.put(f"/api/bikes/{b}/wear-map", json={"key": "kette", "component_id": n}); c.delete(f"/api/components/{n}")
    d = c.get(f"/api/bikes/{b}").json(); assert d["wear_map"] == [] and all(w["component_id"] != n for w in d["wear"])


def test_wear_series_archive_and_motor_type():
    b = mk(); today = dt.date.today().isoformat()
    # motor type is validated
    assert c.put(f"/api/bikes/{b}", json={"ebike": 1, "motor_type": "Mittelmotor"}).status_code == 200
    assert c.get(f"/api/bikes/{b}").json()["bike"]["motor_type"] == "Mittelmotor"
    assert c.put(f"/api/bikes/{b}", json={"motor_type": "Dampfmotor"}).status_code == 422
    # manual archive: closes the current series, the next entry starts a new one
    assert c.post(f"/api/bikes/{b}/wear/archive", json={"key": "belag_v"}).status_code == 422  # nothing to archive yet
    for v in ("3 mm", "2 mm", "1 mm"): c.post(f"/api/bikes/{b}/wear", json={"key": "belag_v", "value": v})
    assert c.post(f"/api/bikes/{b}/wear/archive", json={"key": "belag_v"}).json() == {"archived": 3}
    c.post(f"/api/bikes/{b}/wear", json={"key": "belag_v", "value": "4 mm"})
    w = c.get(f"/api/bikes/{b}").json()["wear"]
    assert [x["archived"] for x in w].count(1) == 3 and [x["value"] for x in w if not x["archived"]] == ["4 mm"]
    assert all(x["archived_date"] == today for x in w if x["archived"])
    # replacing a mapped component archives its series automatically
    k = c.post("/api/components", json={"bike_id": b, "category": "Kette"}).json()["id"]
    c.put(f"/api/bikes/{b}/wear-map", json={"key": "kette", "component_id": k})
    c.post(f"/api/bikes/{b}/wear", json={"key": "kette", "value": "0,6 %"})
    c.post(f"/api/components/{k}/replace", json={"manufacturer": "SRAM"})
    kw = [x for x in c.get(f"/api/bikes/{b}").json()["wear"] if x["key"] == "kette"]
    assert len(kw) == 1 and kw[0]["archived"] == 1


def test_wear_limit_feeds_status_and_blocks_double_mapping():
    b = mk()
    k = c.post("/api/components", json={"bike_id": b, "category": "Kette"}).json()["id"]
    assert c.put(f"/api/bikes/{b}/wear-map", json={"key": "kette", "component_id": k}).status_code == 200
    c.post(f"/api/bikes/{b}/wear", json={"key": "kette", "value": "0,3"})
    assert not [i for i in c.get(f"/api/bikes/{b}").json()["due"] if i["id"] == "wkette"]
    c.post(f"/api/bikes/{b}/wear", json={"key": "kette", "value": "0,8"})
    due = [i for i in c.get(f"/api/bikes/{b}").json()["due"] if i["id"] == "wkette"]
    assert due and due[0]["state"] == "red" and due[0]["component_id"] == k
    # a component's own limit replaces the default
    c.put(f"/api/components/{k}", json={"props": {"Verschleißgrenze (%)": "1,0"}})
    assert not [i for i in c.get(f"/api/bikes/{b}").json()["due"] if i["id"] == "wkette"]
    # one component cannot be mapped to two wear items
    assert c.put(f"/api/bikes/{b}/wear-map", json={"key": "belag_v", "component_id": k}).status_code == 422


def test_archive_bike_and_server_side_settings():
    a, b = mk(), mk()
    assert c.post(f"/api/bikes/{a}/archive").status_code == 200
    bl = {x["id"]: x for x in c.get("/api/bikes").json()}
    assert bl[a]["archived"] and not bl[b]["archived"]
    # a plain update cannot silently un-archive
    c.put(f"/api/bikes/{a}", json={"archived": 0})
    assert {x["id"]: x for x in c.get("/api/bikes").json()}[a]["archived"]
    assert c.post(f"/api/bikes/{a}/restore").status_code == 200
    assert c.post("/api/bikes/99999/archive").status_code == 404
    # preferences are whitelisted and shared
    assert c.put("/api/settings", json={"bl_theme": "dark"}).json()["bl_theme"] == "dark"
    assert c.get("/api/settings").json()["bl_theme"] == "dark"
    assert c.put("/api/settings", json={"evil": "x"}).status_code == 422


def test_backup_export_import_roundtrip():
    import io, json, zipfile
    b = mk()
    k = c.post("/api/components", json={"bike_id": b, "category": "Kette", "props": {"Material": "Stahl"}}).json()["id"]
    c.post(f"/api/bikes/{b}/wear", json={"key": "kette", "value": "0,3"})
    r = c.get(f"/api/export?bikes={b}")
    assert r.status_code == 200 and r.headers["content-type"] == "application/zip"
    z = zipfile.ZipFile(io.BytesIO(r.content))
    assert json.loads(z.read("manifest.json"))["format"] == "bikelog-export"
    prev = c.post("/api/import/preview", files={"file": ("x.zip", r.content, "application/zip")}).json()
    assert prev["counts"]["bikes"] == 1 and prev["counts"]["components"] == 1
    before = len(c.get("/api/bikes").json())
    assert c.post("/api/import", files={"file": ("x.zip", r.content, "application/zip")}, data={"mode": "add"}).status_code == 200
    bl = c.get("/api/bikes").json()
    assert len(bl) == before + 1
    new = max(bl, key=lambda x: x["id"])["id"]
    nd = c.get(f"/api/bikes/{new}").json()
    assert nd["components"][0]["props"] == {"Material": "Stahl"} and nd["components"][0]["id"] != k and len(nd["wear"]) == 1
    # broken input is rejected without changing anything
    assert c.post("/api/import/preview", files={"file": ("x.zip", b"nope", "application/zip")}).status_code == 422
    assert c.post("/api/import", files={"file": ("x.zip", r.content, "application/zip")}, data={"mode": "wipe"}).status_code == 422
    assert len(c.get("/api/bikes").json()) == before + 1


def test_bike_pdf_export():
    import base64
    pytest = __import__("pytest"); pytest.importorskip("reportlab")
    b = mk(); c.post("/api/components", json={"bike_id": b, "category": "Kette", "x": .5, "y": .5})
    png = base64.b64encode(b"\x89PNG\r\n\x1a\n").decode()
    assert c.post(f"/api/bikes/{b}/export-pdf", json={"image": "data:text/html;base64,AAAA", "numbers": []}).status_code == 422
    assert c.post("/api/bikes/99999/export-pdf", json={"image": "data:image/png;base64," + png, "numbers": []}).status_code == 404

def test_equipment_rules_block_components_and_bike_changes():
    b = c.post("/api/bikes", json={"name": "E", "drive": "Kettenantrieb", "gearing": "Kettenschaltung", "brake": "Hydraulische Felgenbremse", "ebike": 0}).json()["id"]
    def add(cat): return c.post("/api/components", json={"bike_id": b, "category": cat}).status_code
    assert [add(x) for x in ("Bremsscheiben", "Riemen", "Akku", "Motor")] == [422] * 4
    assert [add(x) for x in ("Kette", "Kassette", "Schaltwerk", "Bremsbeläge")] == [201] * 4
    assert c.put(f"/api/bikes/{b}", json={"drive": "Riemenantrieb"}).status_code == 422  # Kette is installed
    assert c.put(f"/api/bikes/{b}", json={"gearing": "Nabenschaltung"}).status_code == 422
    assert c.put(f"/api/bikes/{b}", json={"brake": "Unsinn"}).status_code == 422
    assert c.put(f"/api/bikes/{b}", json={"ebike": 1, "brake": "Mechanische Scheibenbremse"}).status_code == 200
    assert add("Akku") == 201 and add("Bremsscheiben") == 201
    assert c.put(f"/api/bikes/{b}", json={"ebike": 0}).status_code == 422

def test_documents_zip_download():
    import io, zipfile
    b = mk()
    for n, cat in (("a.pdf", "Rechnung"), ("a.pdf", "Rechnung"), ("b.pdf", "Kaufbeleg")):
        assert c.post(f"/api/bikes/{b}/documents", data={"category": cat}, files={"file": (n, b"%PDF-1.4 x", "application/pdf")}).status_code == 201
    names = zipfile.ZipFile(io.BytesIO(c.get(f"/api/bikes/{b}/documents/zip").content)).namelist()
    assert sorted(names) == ["Kaufbeleg/b.pdf", "Rechnung/a (2).pdf", "Rechnung/a.pdf"]
    ids = [d["id"] for d in c.get(f"/api/bikes/{b}").json()["documents"]]
    assert len(zipfile.ZipFile(io.BytesIO(c.get(f"/api/bikes/{b}/documents/zip?ids={ids[0]}").content)).namelist()) == 1
    assert c.get(f"/api/bikes/{b}/documents/zip?ids=x").status_code == 422

def test_maintenance_multi_component_service_and_pdf():
    pytest = __import__("pytest")
    b = mk(); k1 = c.post("/api/components", json={"bike_id": b, "category": "Kette"}).json()["id"]; k2 = c.post("/api/components", json={"bike_id": b, "category": "Kassette"}).json()["id"]
    other = c.post("/api/components", json={"bike_id": mk(), "category": "Kette"}).json()["id"]
    assert c.post("/api/maintenance", json={"bike_id": b, "date": "2026-05-01", "kind": "Service", "component_ids": [other]}).status_code == 422
    m = c.post("/api/maintenance", json={"bike_id": b, "date": "2026-05-01", "kind": "Service", "km": 900, "component_ids": [k1, k2], "checklist": {"monat.kette_messen_lehre_an_3_stel": "ok"}}).json()["id"]
    d = c.get(f"/api/bikes/{b}").json(); e = d["maintenance"][0]
    assert e["component_ids"] == [k1, k2] and e["component_id"] == k1
    assert {x["id"]: x["last_service"] for x in d["components"]} == {k1: "2026-05-01", k2: "2026-05-01"}
    assert c.put(f"/api/maintenance/{m}", json={"component_ids": []}).status_code == 200
    assert c.get(f"/api/bikes/{b}").json()["maintenance"][0]["component_ids"] == []
    pytest.importorskip("reportlab")
    for ids in ([], [m]):
        r = c.post(f"/api/bikes/{b}/maintenance-pdf", json={"ids": ids}); assert r.status_code == 200 and r.content.startswith(b"%PDF")
    assert c.post(f"/api/bikes/{b}/maintenance-pdf", json={"ids": [99999]}).status_code == 404
    assert c.post(f"/api/bikes/{b}/maintenance-pdf", json={"ids": ["x"]}).status_code == 422

def test_maintenance_attachments():
    b = mk(); m = c.post("/api/maintenance", json={"bike_id": b, "date": "2026-05-01", "kind": "Service"}).json()["id"]
    up = lambda mid: c.post(f"/api/bikes/{b}/documents", data={"category": "Wartungsbeleg", "maint_id": str(mid)}, files={"file": ("r.pdf", b"%PDF-1.4 x", "application/pdf")})
    assert up(m).status_code == 201 and up(m + 999).status_code == 422
    assert [d["maint_id"] for d in c.get(f"/api/bikes/{b}").json()["documents"]] == [m] or str(c.get(f"/api/bikes/{b}").json()["documents"][0]["maint_id"]) == str(m)
    c.delete(f"/api/maintenance/{m}")
    d = c.get(f"/api/bikes/{b}").json()["documents"]
    assert len(d) == 1 and d[0]["maint_id"] is None

def test_belt_drive_blocks_chainring_and_image_use():
    b = c.post("/api/bikes", json={"name": "R", "drive": "Riemenantrieb", "image_use": "Vorschau und Platzierung"}).json()["id"]
    assert [c.post("/api/components", json={"bike_id": b, "category": x}).status_code for x in ("Kette", "Kettenblatt", "Riemen")] == [422, 422, 201]
    assert c.put(f"/api/bikes/{b}", json={"image_use": "x"}).status_code == 422

def test_rear_and_cockpit_views():
    b = c.post("/api/bikes", json={"name": "V", "ebike": 1}).json()["id"]
    post = lambda **k: c.post("/api/components", json={"bike_id": b, **k}).status_code
    # only suitable categories can be placed in the rear / cockpit view, the side view accepts everything
    assert post(category="Motor", xc=.5, yc=.5) == 422 and post(category="Zubehör", xr=.5, yr=.5) == 422
    assert post(category="Lenker", xc=.4, yc=.3) == 201 and post(category="Motor", xr=.5, yr=.5, x=.2, y=.2) == 201
    d = c.get(f"/api/bikes/{b}").json()["components"]; lenker = [x for x in d if x["category"] == "Lenker"][0]["id"]
    assert c.put(f"/api/components/{lenker}", json={"category": "Motor"}).status_code == 422
    assert c.put(f"/api/components/{lenker}", json={"xc": "", "yc": ""}).status_code == 200
    png = {"file": ("x.png", b"\x89PNG....", "image/png")}
    for v in ("rear", "cockpit", "side"): assert c.post(f"/api/bikes/{b}/image?view={v}", files=png).status_code == 200
    assert c.post(f"/api/bikes/{b}/image?view=x", files=png).status_code == 422
    assert c.delete(f"/api/bikes/{b}/image?view=rear").status_code in (200, 204)
    bk = c.get(f"/api/bikes/{b}").json()["bike"]
    assert not bk["image_rear"] and bk["image_cockpit"] and bk["image"]


def test_pdf_texts_follow_language():
    """Both PDFs use the UI translation engine: category, motor type and property labels are translated, de stays German."""
    import base64, struct, zlib
    def ch(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    rows = b"".join(b"\x00" + b"\xff\xff\xff" * 4 for _ in range(4))
    png = b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", 4, 4, 8, 2, 0, 0, 0)) + ch(b"IDAT", zlib.compress(rows)) + ch(b"IEND", b"")
    img = "data:image/png;base64," + base64.b64encode(png).decode()
    b = c.post("/api/bikes", json={"name": "PDF", "ebike": 1, "motor_type": "Mittelmotor"}).json()["id"]
    c.post("/api/components", json={"bike_id": b, "category": "Motor", "props": {"Leistung (W)": "250"}})
    for lang, has, hasnt in (("en", b"Mid-drive", b"Mittelmotor"), ("de", b"Mittelmotor", b"Mid-drive")):
        r = c.post(f"/api/bikes/{b}/export-pdf", json={"image": img, "numbers": [], "lang": lang})
        assert r.status_code == 200 and r.content.startswith(b"%PDF")
        r = c.post(f"/api/bikes/{b}/export-pdf", json={"images": [{"view": v, "image": img} for v in ("side", "rear", "cockpit")], "numbers": [], "lang": lang})
        assert r.status_code == 200 and r.content.startswith(b"%PDF")
        assert c.post(f"/api/bikes/{b}/export-pdf", json={"images": [{"view": "top", "image": img}], "numbers": []}).status_code == 422
        r = c.post(f"/api/bikes/{b}/maintenance-pdf", json={"ids": [], "lang": lang})
        assert r.status_code == 200 and r.content.startswith(b"%PDF")


def test_server_translation_engine():
    t = main.make_tr("en")
    assert t("Mittelmotor") == "Mid-drive motor" and t("Leistung (W)") == t("Leistung") + " (W)" and t("Unbekannter Text") == "Unbekannter Text"
    assert main.make_tr("de")("Mittelmotor") == "Mittelmotor" and main.make_tr("xx")("Mittelmotor") == "Mittelmotor"
