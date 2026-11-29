# 🚌 City Bus Breakdown Tracker

A responsive web application built with **Flask** and **SQLite** that accepts structured bus breakdown reports, validates and classifies them, dispatches the nearest available recovery vehicle, and lets users and handlers track every report until it is resolved.

Mini project integrating **Automata Theory and Computability ** with **Computer Networks **.

---

## 📌 Problem Statement ( City Bus Breakdown Tracker)

During peak commuting hours, city buses experience tyre punctures, mechanical breakdowns, accidents, fuel issues and electrical faults on different routes. A transport control room must send an available recovery vehicle from a suitable depot without overloading one location.

The organization proposes a responsive web-based City Bus Breakdown Tracker system that accepts structured reports, validates and classifies them, dispatches them to the appropriate handler, and allows users to track progress. The solution must integrate Automata Theory and Computability (BCS503) with Computer Networks (BCS502).

### Part A – Automata Theory and Computability
1. Design a DFA and an equivalent regular expression to validate `BUS[4-digit]-ROUTE[alpha][2-digit]`.
2. Implement both DFA-based and regex-based validation and compare acceptance/rejection for representative valid and invalid inputs.
3. Classify each accepted report into exactly five predefined categories: **Mechanical / Tyre / Accident / Fuel / Electrical**.
4. Implement validation and classification edge cases:
   - Reject incomplete, malformed or unsupported identifiers with meaningful messages.
   - Handle unknown or unmapped codes without silently assigning a valid category.
   - If multiple classification patterns match, apply a documented, deterministic priority rule.
   - Store the validation outcome and category together with the original report.

### Part B – Computer Networks
5. Construct an explicit routing/dispatch table for the handlers, zones and priorities. Assign the nearest of 5 depots using a static distance-lookup table indexed by route prefix. Each depot has a maximum recovery vehicle capacity; overflow redirects to the next nearest depot.
6. Implement a dispatch algorithm that:
   - Extracts the routing key only from a validated report.
   - Looks up the correct zone, branch, team, depot or authority using a table.
   - Checks handler availability and capacity before assigning work.
   - Records the routing decision, priority, timestamp and assignment status.
   - Maintains statuses: Pending, Assigned, In Progress and Resolved.
7. Handle the exceptional scenarios:
   - Unknown zone or routing key: send to a documented central fallback or correction queue.
   - Malformed identifier: reject before dispatch and show the validation reason.
   - Assigned handler unavailable or capacity exceeded: select an eligible backup, escalation path or waiting queue.
   - Priority override: implement the emergency/critical routing rule.
   - Multiple simultaneous reports: apply deterministic queue ordering and prevent duplicate assignments.

### Part C – Frontend and Web Application Development
8. Develop a responsive web application.
9. Include the interfaces: Report Submission Page, User Dashboard, Handler Dashboard, Routing Management Dashboard and Analytics Dashboard.
10. Integrate the frontend, Flask backend and SQLite database so validation, classification, routing, assignment and status tracking operate as one workflow.

### Part D – Testing and Integration
11. Integrate all modules into one working and demonstrable application.
12. Prepare at least 15 test cases covering valid and invalid formats, DFA and regex agreement, all five categories and conflicting patterns, unknown routing zones and invalid codes, handler availability, capacity overflow and fallback dispatch, and priority overrides, multiple incoming reports and queue ordering.
13. Demonstrate the full workflow: report submission → validation → classification → routing-table lookup → handler assignment or escalation → status update → resolution.

### Additional features implemented
- **30-minute watch:** if a dispatched vehicle has not reached the breakdown location after 30 minutes, an alert is sent to the handler with the driver's ID, name and phone number. The handler can click **Contact driver**, which changes to **✔ Contacted driver**.
- **Heavy traffic reroute:** the handler can dispatch a backup vehicle from a different depot via an alternate route.

---

## ✨ Features

| Area | What it does |
|---|---|
| Validation | DFA (states q0–q16) and equivalent regex, live feedback with the state trace and meaningful error messages |
| Reporter name | Letters and spaces only (checked in the browser and on the server) |
| Report form | Bus/route ID, driver ID, breakdown location, reporter name, breakdown code dropdown (ACC, TYR, MEC, FUL, ELE, each expanded), description, urgency |
| Classification | Mechanical, Tyre, Accident, Fuel, Electrical. Conflict priority: **Accident > Electrical > Fuel > Mechanical > Tyre** |
| Urgency colours | Low (green), Normal (blue), High (amber), Critical (red). Accidents are always Critical |
| Dispatch | Nearest of 5 depots, overflow to the next nearest, unavailable depots skipped, waiting queue ordered by priority, then time, then ID |
| Dispatch route | Route diagram with distance and estimated arrival time on the result card |
| Priority override | A Critical report can pre-empt a lower-priority vehicle that is still on its way |
| Fallbacks | Unknown zone goes to the central fallback queue; unknown code goes to the correction queue |
| Duplicates | A second open report for the same bus and route is rejected |
| Handler site | Key-protected. Depot availability and capacity, active assignments, 30-minute alerts, contact driver, traffic reroute, analytics, routing table, event log |

---

## 🧰 Technology Stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, CSS3, vanilla JavaScript, inline SVG (served by Flask) |
| Backend | Python 3, Flask (REST API, JSON) |
| Database | SQLite (`sqlite3`) |
| Validation | Hand-written DFA + Python `re` module |
| Testing | pytest |

> The problem statement suggests the MERN stack but also asks for Flask and SQLite. This project follows the Flask + SQLite requirement with a plain JavaScript frontend. The JSON API can be used by a React frontend unchanged.

---

## 📁 Project Structure

```
.
├── app.py              # Flask app: REST API, DFA, classification, dispatch engine, SQLite
├── static/
│   ├── index.html      # Reporter site  -> /
│   ├── handler.html    # Handler site   -> /handler
│   └── style.css
├── test_app.py         # 31 pytest test cases
├── requirements.txt
└── README.md
```

---

## 🚀 Getting Started

**Requirements:** Python 3.9 or newer.

```bash
git clone <your-repository-url>
cd <repository-folder>
pip install -r requirements.txt
python app.py
```

Open:
- **Reporter site:** http://127.0.0.1:5000
- **Handler site:** http://127.0.0.1:5000/handler

The database file `cbt.db` is created and seeded automatically with 5 depots and 10 drivers (BUS1001 to BUS1010). If you ran an older version, delete the old `cbt.db` first.

**Handler key (demo):** `handler123`. Change it with an environment variable:
```bash
HANDLER_KEY=mysecret python app.py        # Windows PowerShell: $env:HANDLER_KEY="mysecret"; python app.py
```

### Run the tests
```bash
pytest -q
```

### Quick demo
1. On the reporter site, submit a report: bus ID `BUS1001-ROUTEA12`, a location, your name (letters only) and a description such as "front tyre puncture".
2. Open `/handler` and enter the key.
3. Click **+30 min** to simulate 30 minutes passing. An alert appears with the driver ID, name and phone.
4. Click **Contact driver** (it becomes ✔ Contacted driver) or **Heavy traffic → backup via another route**.
5. Click **Vehicle arrived**, then **Resolved**.

---

## 🧠 Automata Theory Details

**Language:** `B U S d d d d - R O U T E [A-Z] d d`, for example `BUS1001-ROUTEA12`.

**Regular expression:** `^BUS\d{4}-ROUTE[A-Z]\d{2}$`

**DFA:** M = (Q, Σ, δ, q0, F)
- Q = {q0, q1, …, q16, dead}
- Σ = {A–Z, 0–9, `-`}
- Start state q0, accepting states F = {q16}
- δ reads exactly one expected symbol per state (B, U, S, four digits, `-`, R, O, U, T, E, one letter, two digits). Any other symbol, or extra input, moves to the dead state.

The DFA and the regex describe the same regular language, and the tests check that they agree. Error messages use the position where the DFA died, for example `Unexpected "1" at position 8; expected R`.

---

## 🌐 Routing Table (distance in km)

| Route prefix | Zone | North | South | East | West | Central |
|---|---|---|---|---|---|---|
| A | North | **2** | 9 | 7 | 8 | 4 |
| B | North | **3** | 10 | 6 | 9 | 5 |
| C | East | 6 | 9 | **2** | 10 | 5 |
| D | East | 7 | 8 | **3** | 9 | 4 |
| E | South | 9 | **2** | 8 | 6 | 5 |
| F | South | 10 | **3** | 9 | 5 | 4 |
| G | West | 8 | 6 | 10 | **2** | 5 |
| H | West | 9 | 7 | 9 | **3** | 4 |

Depot capacities: North 2, South 2, East 1, West 2, Central 3 (editable by the handler). Any other prefix is an unknown zone and goes to the central fallback queue.

---

## 🔌 REST API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/validate?id=` | DFA and regex verdict with trace |
| POST | `/api/reports` | Submit a report |
| GET | `/api/reports` | List reports with counts |
| GET | `/api/reports/<id>` | Track one report |
| GET | `/api/handler/state` | Handler dashboard data |
| POST | `/api/handler/depots/<n>` | Set depot availability or capacity |
| POST | `/api/handler/clock` | Advance the simulated clock |
| POST | `/api/handler/reports/<id>/<action>` | `arrive`, `resolve`, `traffic`, `contact`, `category`, `central` |

Handler endpoints require the request header `X-Handler-Key`.

### Database tables
| Table | Purpose |
|---|---|
| `reports` | Original report, validation outcome, category, priority, zone, status, handler, location, driver ID |
| `vehicles` | Dispatched vehicles per report (primary or backup, route, time) |
| `depots` | Name, capacity, availability |
| `drivers` | Driver ID, name and phone for each bus |
| `alerts` | 30-minute alerts sent to handlers |
| `events` | Timeline of every action |
| `meta` | Simulated clock and report counter |

---

## ✅ Test Coverage (31 tests)

| Scenario | Covered |
|---|---|
| Valid and invalid formats, DFA = regex | ✔ |
| All five categories | ✔ |
| Conflicting patterns (priority rule) | ✔ |
| Unknown code and unknown zone | ✔ |
| Capacity overflow and unavailable depot (fallback) | ✔ |
| Priority override and queue ordering | ✔ |
| Duplicate prevention | ✔ |
| Reporter name letters only, location required, driver ID | ✔ |
| 30-minute alert with driver details, contacted driver | ✔ |
| Heavy-traffic backup via another route | ✔ |
| Status flow: Pending → Assigned → In Progress → Resolved | ✔ |
| Handler API protected by key | ✔ |

---

## ⚠️ Limitations
- The 30-minute timer uses a simulated clock (the +10 / +30 min buttons) for demonstration.
- Distances and arrival times come from a static table, not live maps or GPS.
- The handler key is a demo-level check, not production authentication.
- SQLite suits a demo; a production system should use PostgreSQL or MySQL.

## 🔮 Future Improvements
- Real-time GPS tracking and live-traffic rerouting
- SMS or push notifications to drivers and handlers
- Proper authentication with hashed passwords and tokens
- React frontend

