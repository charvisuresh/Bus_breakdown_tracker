"""City Bus Breakdown Tracker - Flask + SQLite backend.
Reporter site: /   Handler site: /handler (needs X-Handler-Key)."""
import functools, os, re, sqlite3
from flask import Flask, g, jsonify, request, send_from_directory

app = Flask(__name__, static_folder="static", static_url_path="/static")
app.config.update(DB=os.environ.get("CBT_DB", "cbt.db"), KEY=os.environ.get("HANDLER_KEY", "handler123"))

# ---------- Part A: DFA + regex ----------
RX = re.compile(r"^BUS\d{4}-ROUTE[A-Z]\d{2}$")
SPEC = list("BUS") + ["d"] * 4 + ["-"] + list("ROUTE") + ["a", "d", "d"]   # d=digit, a=A-Z; q0..q16, q16 accepting

def exp(q):
    return "end of input" if q >= len(SPEC) else {"d": "a digit", "a": "a letter A-Z"}.get(SPEC[q], f'"{SPEC[q]}"')

def step_ok(sp, c):
    return c in "0123456789" if sp == "d" else c in "ABCDEFGHIJKLMNOPQRSTUVWXYZ" if sp == "a" else c == sp

def dfa(s):
    q, trace = 0, ["q0"]
    for i, c in enumerate(s):
        if q >= len(SPEC) or not step_ok(SPEC[q], c):
            return dict(ok=False, trace=trace + ["DEAD"], msg=f'Unexpected "{c}" at position {i+1}; expected {exp(q)}')
        q += 1; trace.append(f"q{q}")
    ok = q == len(SPEC)
    return dict(ok=ok, trace=trace, msg="" if ok else "Identifier is empty" if not s else f"Incomplete identifier; expected {exp(q)} next")

ORDER = ["Accident", "Electrical", "Fuel", "Mechanical", "Tyre"]   # deterministic conflict rule
KW = {"Accident": r"accident|collision|crash", "Electrical": r"battery|wiring|electrical|light|short.?circuit|fuse",
      "Fuel": r"fuel|diesel|petrol", "Mechanical": r"engine|brake|gearbox|clutch|overheat|mechanical|axle",
      "Tyre": r"tyre|tire|puncture|flat|burst"}
CODES = {"ACC": "Accident", "ELE": "Electrical", "FUL": "Fuel", "MEC": "Mechanical", "TYR": "Tyre"}
PRI = ["", "Low", "Normal", "High", "Critical"]

def classify(code, desc):
    cc = CODES.get(code)
    if code and not cc:
        return None, f'Unknown code "{code}" - not silently mapped; sent to correction queue.'
    m = {cc} if cc else set()
    m |= {c for c in ORDER if re.search(KW[c], desc, re.I)}
    if not m:
        return None, "No category pattern matched; sent to correction queue."
    cat = next(c for c in ORDER if c in m)
    return cat, (f"Conflict {sorted(m)} resolved: Accident > Electrical > Fuel > Mechanical > Tyre." if len(m) > 1 else "")

# ---------- Part B: routing table ----------
DEPOTS = [("North Depot", 2), ("South Depot", 2), ("East Depot", 1), ("West Depot", 2), ("Central Depot", 3)]
DIST = {"A": [2, 9, 7, 8, 4], "B": [3, 10, 6, 9, 5], "C": [6, 9, 2, 10, 5], "D": [7, 8, 3, 9, 4],
        "E": [9, 2, 8, 6, 5], "F": [10, 3, 9, 5, 4], "G": [8, 6, 10, 2, 5], "H": [9, 7, 9, 3, 4]}
ZONE = dict(A="North", B="North", C="East", D="East", E="South", F="South", G="West", H="West")
CENTRAL = [9, 9, 9, 9, 1]
DRIVERS = [("Ravi Kumar", "9800000001"), ("Anita Rao", "9800000002"), ("Suresh N", "9800000003"), ("Meena S", "9800000004"),
           ("Imran Khan", "9800000005"), ("Divya P", "9800000006"), ("Arjun M", "9800000007"), ("Latha R", "9800000008"),
           ("Kiran B", "9800000009"), ("Farhan A", "9800000010")]
SCHEMA = """
create table if not exists meta(k primary key, v);
create table if not exists depots(id integer primary key, name, cap integer, avail integer default 1);
create table if not exists drivers(bus primary key, driver_id, name, phone);
create table if not exists reports(id primary key, full, bus, key, reporter, loc, driver_id, contacted integer default 0, code, descr, urgency, dfa, rx, errors, cat,
  priority, rank integer, zone, status, handler, t integer, alerted integer default 0, escalated integer default 0,
  traffic integer default 0, note default '');
create table if not exists vehicles(id integer primary key autoincrement, rid, depot integer, role, path, at integer, active integer default 1);
create table if not exists events(id integer primary key autoincrement, rid, t integer, msg);
create table if not exists alerts(id integer primary key autoincrement, rid, t integer, msg, driver_id, driver_name, phone, ack integer default 0);
"""

def conn():
    if "db" not in g:
        g.db = sqlite3.connect(app.config["DB"]); g.db.row_factory = sqlite3.Row
    return g.db

@app.teardown_appcontext
def close(_):
    d = g.pop("db", None)
    if d is not None:
        d.commit(); d.close()

def q(sql, *a): return conn().execute(sql, a)

def init_db():
    with app.app_context():
        conn().executescript(SCHEMA)
        for col in ("loc", "driver_id", "contacted integer default 0"):          # migrate older cbt.db files
            try: conn().execute(f"alter table reports add column {col}")
            except sqlite3.OperationalError: pass
        if not q("select 1 from depots").fetchone():
            for i, (n, c) in enumerate(DEPOTS): q("insert into depots values(?,?,?,1)", i, n, c)
            for i, (n, p) in enumerate(DRIVERS): q("insert into drivers values(?,?,?,?)", f"BUS{1001+i}", f"DRV-{101+i}", n, p)
            q("insert into meta values('clock',0),('seq',0)")

def fmt(m): m += 480; return f"{m//60%24:02d}:{m%60:02d}"
def now(): return int(q("select v from meta where k='clock'").fetchone()[0])
def log(rid, msg): q("insert into events(rid,t,msg) values(?,?,?)", rid, now(), msg)
def used(i): return q("select count(*) from vehicles where active=1 and depot=?", i).fetchone()[0]
def rep(rid): return q("select * from reports where id=?", rid).fetchone()

def submit(f):
    s = (f.get("id") or "").strip(); d = dfa(s); rx = bool(RX.match(s))
    errs = [] if d["ok"] and rx else [d["msg"] or "Regex mismatch"]
    name = (f.get("reporter") or "").strip()
    if not name: errs.append("Reporter name is required")
    elif not re.fullmatch(r"[A-Za-z]+( [A-Za-z]+)*", name): errs.append("Reporter name must contain letters only (no digits or symbols)")
    if not (f.get("loc") or "").strip(): errs.append("Breakdown location is required")
    if (f.get("driver_id") or "").strip() and not re.fullmatch(r"DRV-\d{3}", f["driver_id"].strip().upper()): errs.append("Driver ID must look like DRV-101")
    if not (f.get("desc") or "").strip(): errs.append("Description is required")
    if not errs and q("select 1 from reports where full=? and status not in('Resolved','Rejected')", s).fetchone():
        errs.append("Duplicate: an open report already exists for this bus/route")
    seq = int(q("select v from meta where k='seq'").fetchone()[0]) + 1
    q("update meta set v=? where k='seq'", seq); rid = f"CBT-{seq:04d}"
    code = (f.get("code") or "").strip().upper(); d0 = driver(s[:7]); drv = (f.get("driver_id") or "").strip().upper() or (d0["driver_id"] if d0 else "UNREGISTERED"); urg = f.get("urgency") if f.get("urgency") in PRI[1:] else "Normal"
    row = dict(id=rid, full=s, bus=s[:7], key=s[13:], reporter=name, loc=(f.get("loc") or "").strip(), driver_id=drv, code=code, descr=f.get("desc", ""), urgency=urg,
               dfa=int(d["ok"]), rx=int(rx), errors="; ".join(errs), cat=None, priority=None, rank=0, zone=None, status="Rejected",
               handler="-", t=now(), note="")
    if not errs:
        cat, note = classify(code, row["descr"])
        pr = "Critical" if cat == "Accident" else urg
        zone = ZONE.get(row["key"][0]); row.update(cat=cat, note=note, priority=pr, rank=PRI.index(pr), zone=zone, status="Pending",
                                                   handler="Correction queue" if not cat else "Waiting queue")
        if not zone: row.update(handler="Central control room (fallback queue)", note=note + " Unknown routing zone -> central fallback queue.")
    q(f"insert into reports({','.join(row)}) values({','.join('?'*len(row))})", *row.values())
    log(rid, "Rejected: " + row["errors"] if errs else f"Validated (DFA+regex). Category {cat or 'UNCLASSIFIED'}, priority {pr}")
    if not errs: process_queue()
    return rid

def process_queue():
    for r in q("select id from reports where status='Pending' and zone is not null and cat is not null order by rank desc,t,id").fetchall():
        dispatch(r["id"])

def dispatch(rid, role="primary", excl=()):
    r = rep(rid); dist = DIST.get(r["key"][0], CENTRAL)
    order = [i for i in sorted(range(5), key=lambda i: dist[i]) if i not in excl]
    dep = {d["id"]: d for d in q("select * from depots")}
    pick = next((i for i in order if dep[i]["avail"] and used(i) < dep[i]["cap"]), None)
    if pick is None and r["rank"] == 4 and role == "primary":           # priority override: pre-empt lower job still en route
        for j in order:
            v = q("select v.id vid, r.id rid from vehicles v join reports r on r.id=v.rid where v.active=1 and v.depot=? and r.status='Assigned' and r.rank<4 and r.id!=? order by r.rank, r.t desc limit 1", j, rid).fetchone()
            if v and dep[j]["avail"]:
                q("update vehicles set active=0 where id=?", v["vid"])
                if not q("select 1 from vehicles where active=1 and rid=?", v["rid"]).fetchone():
                    q("update reports set status='Pending', handler='Waiting queue', alerted=0 where id=?", v["rid"])
                log(v["rid"], f"Vehicle pre-empted by Critical {rid}"); log(rid, f"PRIORITY OVERRIDE: took vehicle from {dep[j]['name']} (was on {v['rid']})")
                pick = j; break
    if pick is None:
        if role == "primary":
            if r["handler"] != "Waiting queue": q("update reports set handler='Waiting queue' where id=?", rid)
        else:
            q("update reports set escalated=1 where id=?", rid); log(rid, "No backup vehicle available -> ESCALATED to control room")
        return False
    if pick != order[0]: log(rid, f"Overflow: nearest depot {dep[order[0]]['name']} full/unavailable -> {dep[pick]['name']}")
    path = "Alternate route (bypass)" if role == "backup" else "Primary corridor"
    q("insert into vehicles(rid,depot,role,path,at) values(?,?,?,?,?)", rid, pick, role, path, now())
    q("update reports set status='Assigned'" + (", handler=?" if role == "primary" else "") + " where id=?", *([dep[pick]["name"]] if role == "primary" else []), rid)
    log(rid, f"{'Backup' if role=='backup' else 'Vehicle'} dispatched from {dep[pick]['name']} via {path}")
    return True

def driver(bus): return q("select * from drivers where bus=?", bus).fetchone()

def tick(m):
    q("update meta set v=v+? where k='clock'", m); c = now()
    for r in q("select * from reports where status='Assigned' and alerted=0").fetchall():
        v = q("select * from vehicles where rid=? and role='primary' and active=1", r["id"]).fetchone()
        if v and c - v["at"] >= 30:
            d = driver(r["bus"]); msg = f"{r['id']} ({r['full']}): vehicle NOT arrived after 30 min. Contact the driver."
            q("insert into alerts(rid,t,msg,driver_id,driver_name,phone) values(?,?,?,?,?,?)", r["id"], c, msg,
              r["driver_id"] or (d["driver_id"] if d else "UNREGISTERED"), d["name"] if d else "-", d["phone"] if d else "-")
            q("update reports set alerted=1 where id=?", r["id"]); log(r["id"], "ALERT sent to handler (30 min, not arrived)")

def ack(rid): q("update alerts set ack=1 where rid=?", rid)

def act(rid, a, body):
    r = rep(rid)
    if not r: return None
    if a == "arrive" and r["status"] == "Assigned":
        keep = q("select id from vehicles where rid=? and active=1 order by id limit 1", rid).fetchone()
        q("update vehicles set active=0 where rid=? and id!=?", rid, keep["id"]); q("update reports set status='In Progress' where id=?", rid)
        log(rid, "Vehicle arrived; repair in progress"); ack(rid); process_queue()
    elif a == "resolve" and r["status"] in ("Assigned", "In Progress"):
        q("update vehicles set active=0 where rid=?", rid); q("update reports set status='Resolved' where id=?", rid); log(rid, "Resolved"); ack(rid); process_queue()
    elif a == "traffic" and r["status"] == "Assigned":
        q("update reports set traffic=1 where id=?", rid); log(rid, "Heavy traffic reported on primary route")
        dispatch(rid, "backup", [v["depot"] for v in q("select depot from vehicles where rid=?", rid)]); ack(rid)
    elif a == "contact":
        d = driver(r["bus"]); log(rid, f"Handler contacted driver {d['driver_id']} {d['name']} ({d['phone']})" if d else "Handler tried to contact driver: none registered"); q("update reports set contacted=1 where id=?", rid)
    elif a == "category" and body.get("cat") in ORDER and not r["cat"]:
        pr = "Critical" if body["cat"] == "Accident" else r["urgency"]
        q("update reports set cat=?, priority=?, rank=?, note=note||' Manually classified.', handler='Waiting queue' where id=?", body["cat"], pr, PRI.index(pr), rid); log(rid, "Handler set category " + body["cat"]); process_queue()
    elif a == "central" and not r["zone"]:
        q("update reports set zone='Central (manual)', key='H'||substr(key,2) where id=?", rid); log(rid, "Manual dispatch via central depot"); process_queue()
    return detail(rid)

def detail(rid):
    r = rep(rid)
    if not r: return None
    d = dict(r); d["time"] = fmt(r["t"]); d["errors"] = [e for e in (r["errors"] or "").split("; ") if e]
    d["vehicles"] = [dict(depot=x["name"], role=x["role"], path=x["path"], at=fmt(x["at"]), active=bool(x["active"]), depot_id=x["depot"]) for x in
                     q("select v.*, d.name from vehicles v join depots d on d.id=v.depot where rid=? order by v.id", rid)]
    for x in d["vehicles"]:
        x["km"] = DIST.get(r["key"][0], CENTRAL)[x["depot_id"]] + (3 if x["role"] == "backup" else 0); x["eta"] = max(5, x["km"] * 3)
    d["log"] = [f"{fmt(e['t'])} {e['msg']}" for e in q("select * from events where rid=? order by id", rid)]
    dr = driver(r["bus"]); d["driver"] = dict(dr) if dr else None
    return d

def handler_only(f):
    @functools.wraps(f)
    def w(*a, **k):
        if request.headers.get("X-Handler-Key") != app.config["KEY"]: return jsonify(error="Handler key required"), 401
        return f(*a, **k)
    return w

# ---------- routes: two separate sites ----------
@app.get("/")
def reporter_site(): return send_from_directory("static", "index.html")
@app.get("/handler")
def handler_site(): return send_from_directory("static", "handler.html")

@app.get("/api/validate")
def validate():
    s = request.args.get("id", ""); d = dfa(s); return jsonify(dfa=d["ok"], regex=bool(RX.match(s)), trace=d["trace"], msg=d["msg"])

@app.post("/api/reports")
def create(): return jsonify(detail(submit(request.get_json(force=True) or {}))), 201

@app.get("/api/reports/<rid>")
def one(rid):
    d = detail(rid.upper()); d and d.pop("driver")        # drivers' contact info stays handler-only
    return (jsonify(d), 200) if d else (jsonify(error="Report not found"), 404)

@app.get("/api/reports")
def listing():
    rows = q("select id,full,cat,priority,zone,status,handler,t from reports order by rowid desc").fetchall()
    c = lambda *s: sum(r["status"] in s for r in rows)
    return jsonify(reports=[dict(r) for r in rows], counts=dict(total=len(rows), pending=c("Pending"), assigned=c("Assigned", "In Progress"), resolved=c("Resolved")))

@app.get("/api/handler/state")
@handler_only
def state():
    grp = lambda col: {(r[0] or "Unknown"): r[1] for r in q(f"select {col}, count(*) from reports where status!='Rejected' group by 1")}
    rows = [detail(r["id"]) for r in q("select id from reports where status!='Rejected' order by rowid desc limit 100")]
    return jsonify(clock=fmt(now()), depots=[dict(d, used=used(d["id"])) for d in q("select * from depots")], reports=rows,
                   alerts=[dict(a, time=fmt(a["t"])) for a in q("select a.*, r.contacted from alerts a join reports r on r.id=a.rid where a.ack=0 order by a.id desc")],
                   queue=[r["id"] for r in q("select id from reports where status='Pending' and zone is not null and cat is not null order by rank desc,t,id")],
                   events=[dict(e, time=fmt(e["t"])) for e in q("select * from events order by id desc limit 40")],
                   routing=dict(dist=DIST, zone=ZONE, depots=[d[0] for d in DEPOTS]),
                   stats=dict(zone=grp("zone"), category=grp("cat"), status=grp("status")))

@app.post("/api/handler/depots/<int:i>")
@handler_only
def depot(i):
    b = request.get_json(force=True)
    if "avail" in b: q("update depots set avail=? where id=?", int(bool(b["avail"])), i)
    if "cap" in b: q("update depots set cap=? where id=?", max(0, int(b["cap"])), i)
    process_queue(); return jsonify(ok=True)

@app.post("/api/handler/clock")
@handler_only
def clock(): tick(int((request.get_json(force=True) or {}).get("minutes", 1))); return jsonify(clock=fmt(now()))

@app.post("/api/handler/reports/<rid>/<a>")
@handler_only
def action(rid, a):
    d = act(rid, a, request.get_json(silent=True) or {}); return (jsonify(d), 200) if d else (jsonify(error="Not found"), 404)

init_db()
if __name__ == "__main__":
    app.run(debug=True)
