# City Bus Breakdown Tracker (Flask + SQLite)
Two separate sites: Reporter `/` and Handler control room `/handler` (handler API needs header `X-Handler-Key`, env `HANDLER_KEY`, default `handler123`).
```
pip install -r requirements.txt
python app.py        # http://127.0.0.1:5000  (SQLite file cbt.db, auto-created and seeded with 5 depots + 10 drivers BUS1001-BUS1010)
pytest -q            # 25 test cases
```
Tables: depots, drivers (driver_id/name/phone per bus), reports, vehicles, events, alerts, meta (simulated clock).
Demo: submit `BUS1001-ROUTEA12`, open `/handler`, click +30 min -> alert shows driver ID DRV-101 + phone; click Heavy traffic -> backup vehicle via alternate route.
