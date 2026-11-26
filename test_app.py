import pytest
import app as A

H = {"X-Handler-Key": "handler123"}

@pytest.fixture
def c(tmp_path):
    A.app.config.update(DB=str(tmp_path / "t.db"), TESTING=True); A.init_db()
    return A.app.test_client()

def post(c, bus, letter, desc, **o):
    return c.post("/api/reports", json=dict(id=f"BUS{bus}-ROUTE{letter}12", reporter="Test User", loc="Test Road", desc=desc, **o)).get_json()
def dep(c, i, **b): c.post(f"/api/handler/depots/{i}", json=b, headers=H)
def act(c, rid, a, **b): return c.post(f"/api/handler/reports/{rid}/{a}", json=b, headers=H).get_json()

@pytest.mark.parametrize("s,ok", [("BUS1001-ROUTEA12", 1), ("BUS123-ROUTEA12", 0), ("bus1001-ROUTEA12", 0), ("BUS1001-ROUTEA1", 0),
    ("BUS1001ROUTEA12", 0), ("BUS1001-ROUTE112", 0), ("BUS10011-ROUTEA12", 0), ("", 0)])
def test_dfa_regex_agree(c, s, ok):                                   # 8 cases
    d = c.get("/api/validate", query_string={"id": s}).get_json()
    assert d["dfa"] == d["regex"] == bool(ok)

@pytest.mark.parametrize("desc,cat", [("Engine overheating", "Mechanical"), ("Tyre puncture", "Tyre"), ("Collision at junction", "Accident"),
    ("Out of diesel", "Fuel"), ("Battery wiring fault", "Electrical")])
def test_all_five_categories(c, desc, cat):                           # 5 cases
    assert post(c, 1001, "A", desc)["cat"] == cat

def test_conflict_priority(c): r = post(c, 1001, "A", "Tyre burst then collision", code="TYR"); assert r["cat"] == "Accident" and r["priority"] == "Critical"
def test_unknown_code(c): r = post(c, 1001, "A", "Engine noise", code="QQQ"); assert r["cat"] is None and r["handler"] == "Correction queue" and not r["vehicles"]
def test_unknown_zone(c): r = post(c, 1001, "Z", "Tyre puncture"); assert r["zone"] is None and "fallback" in r["handler"] and not r["vehicles"]
def test_overflow(c):
    for b in (2001, 2002): post(c, b, "A", "Tyre puncture")
    assert post(c, 2003, "A", "Tyre puncture")["handler"] == "Central Depot"
def test_unavailable(c): dep(c, 0, avail=False); assert post(c, 2004, "A", "Tyre puncture")["handler"] == "Central Depot"
def test_priority_override(c):
    for i in (1, 2, 3, 4): dep(c, i, avail=False)
    dep(c, 0, cap=1); a = post(c, 3001, "A", "Tyre puncture"); b = post(c, 3002, "A", "Collision")
    assert b["status"] == "Assigned" and c.get(f"/api/reports/{a['id']}").get_json()["status"] == "Pending"
def test_queue_order(c):
    for i in range(5): dep(c, i, avail=False)
    lo = post(c, 4001, "A", "Tyre puncture", urgency="Low"); hi = post(c, 4002, "A", "Tyre puncture", urgency="High")
    dep(c, 0, avail=True, cap=1)
    assert c.get(f"/api/reports/{hi['id']}").get_json()["status"] == "Assigned" and c.get(f"/api/reports/{lo['id']}").get_json()["status"] == "Pending"
def test_duplicate(c): post(c, 5001, "A", "Tyre puncture"); assert post(c, 5001, "A", "Tyre again")["status"] == "Rejected"
def test_alert_with_driver_id(c):
    r = post(c, 1001, "A", "Tyre puncture"); c.post("/api/handler/clock", json={"minutes": 29}, headers=H)
    assert not c.get("/api/handler/state", headers=H).get_json()["alerts"]
    c.post("/api/handler/clock", json={"minutes": 1}, headers=H); a = c.get("/api/handler/state", headers=H).get_json()["alerts"]
    assert len(a) == 1 and a[0]["driver_id"] == "DRV-101" and a[0]["phone"]
def test_traffic_backup(c):
    r = post(c, 7001, "A", "Tyre puncture"); d = act(c, r["id"], "traffic"); v = d["vehicles"]
    assert len(v) == 2 and v[1]["role"] == "backup" and v[1]["depot"] != v[0]["depot"]
def test_status_flow(c):
    r = post(c, 8001, "A", "Tyre puncture"); assert r["status"] == "Assigned"
    assert act(c, r["id"], "arrive")["status"] == "In Progress" and act(c, r["id"], "resolve")["status"] == "Resolved"
def test_handler_site_protected(c): assert c.get("/api/handler/state").status_code == 401

@pytest.mark.parametrize("name,ok", [("Ravi Kumar", 1), ("Ravi123", 0), ("R@vi", 0), ("", 0)])
def test_reporter_name_letters_only(c, name, ok):
    r = c.post("/api/reports", json=dict(id="BUS1001-ROUTEA12", reporter=name, loc="X Road", desc="Tyre puncture")).get_json()
    assert (r["status"] != "Rejected") == bool(ok)
def test_location_required_and_driver_id(c):
    assert c.post("/api/reports", json=dict(id="BUS1001-ROUTEA12", reporter="Ravi", desc="Tyre")).get_json()["status"] == "Rejected"
    r = post(c, 1002, "A", "Tyre puncture", driver_id="DRV-150"); assert r["driver_id"] == "DRV-150" and r["loc"] == "Test Road" and r["vehicles"][0]["eta"] >= 5

def test_contact_driver_marks_contacted(c):
    r = post(c, 1001, "A", "Tyre puncture"); assert not r["contacted"]
    assert act(c, r["id"], "contact")["contacted"] == 1
    c.post("/api/handler/clock", json={"minutes": 30}, headers=H)
    a = c.get("/api/handler/state", headers=H).get_json()["alerts"]; assert a and a[0]["contacted"] == 1
