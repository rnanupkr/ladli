"""Which delivery person is the best choice for an order?

Looks at three things: the size of the order (cans) against what the person's vehicle can carry,
the time of the delivery against the person's duty hours, and how much they already have around that time.
"""
from collections import defaultdict

from ..db import db
from ..utils.http import not_found, oid

TRIP_WINDOW_MINUTES = 60  # deliveries this close together are carried in the same trip
OPEN = ["ASSIGNED", "ACCEPTED"]


def _mins(t):
    h, m = str(t).split(":")[:2]
    return int(h) * 60 + int(m)


def on_duty(emp, time_s):
    start, end = emp.get("duty_start"), emp.get("duty_end")
    if not start or not end:
        return True  # no duty time written: always available
    t, a, b = _mins(time_s), _mins(start), _mins(end)
    return a <= t <= b if a <= b else (t >= a or t <= b)


def suggest(slots, exclude_delivery_ids=()):
    """slots: [{"date": "YYYY-MM-DD", "time": "HH:MM", "cans": n}, ...] (one for an order, several when giving many at once).

    Returns ``{"cans", "employees": [...best first...], "recommended_id"}``.
    """
    cans = sum(s["cans"] for s in slots)
    first = min(slots, key=lambda s: (s["date"], s["time"]))
    emps = list(db().employees.find({"active": True, "employment_status": "ACTIVE"}))
    open_docs = defaultdict(list)
    if emps:
        for d in db().deliveries.find({"employee_id": {"$in": [e["_id"] for e in emps]}, "delivery_status": {"$in": OPEN},
                                       "delivery_date": {"$in": sorted({s["date"] for s in slots})}},
                                      {"employee_id": 1, "delivery_date": 1, "delivery_time": 1, "total_cans": 1}):
            if d["_id"] not in exclude_delivery_ids:
                open_docs[d["employee_id"]].append(d)
    rows = []
    for e in emps:
        mine = open_docs[e["_id"]]
        load = sum(d["total_cans"] for d in mine
                   if d["delivery_date"] == first["date"] and abs(_mins(d["delivery_time"]) - _mins(first["time"])) < TRIP_WINDOW_MINUTES)
        cap = e.get("capacity")
        free = None if cap is None else max(0, cap - load)
        duty_ok = all(on_duty(e, s["time"]) for s in slots)
        fits = True if free is None else free >= cans
        group = 0 if duty_ok and fits else 1 if fits else 2 if duty_ok else 3
        rows.append({
            "id": e["_id"], "name": e["full_name"], "code": e["employee_code"], "vehicle": e.get("vehicle"),
            "capacity": cap, "duty_start": e.get("duty_start"), "duty_end": e.get("duty_end"),
            "on_duty": duty_ok, "fits": fits, "load": load, "free": free,
            "deliveries_that_day": len([d for d in mine if d["delivery_date"] == first["date"]]),
            "_key": (group, cap if (cap and fits) else 10**6, len([d for d in mine if d["delivery_date"] == first["date"]]), e["full_name"].lower()),
        })
    rows.sort(key=lambda r: r["_key"])
    for r in rows:
        r.pop("_key")
    best = rows[0] if rows and rows[0]["on_duty"] and rows[0]["fits"] else None
    for r in rows:
        r["recommended"] = bool(best and r is best)
    return {"cans": cans, "employees": rows, "recommended_id": best["id"] if best else None}


def suggest_for_order(order):
    return suggest([{"date": order["delivery_date"], "time": order["delivery_time"], "cans": order["total_cans"]}])


def suggest_for_deliveries(delivery_ids):
    ids = [oid(i, "Delivery") for i in delivery_ids]
    docs = list(db().deliveries.find({"_id": {"$in": ids}}))
    if not docs:
        raise not_found("Delivery")
    slots = [{"date": d["delivery_date"], "time": d["delivery_time"], "cans": d["total_cans"]} for d in docs]
    return suggest(slots, exclude_delivery_ids=set(ids))


def suggest_for_slot(date_s, time_s, cans):
    """Best person for an order that is not saved yet (the instant order screen)."""
    return suggest([{"date": date_s, "time": time_s, "cans": cans}])
