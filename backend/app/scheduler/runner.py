"""Dedicated background scheduler process.

Run exactly once per deployment (``laadli-scheduler.service``) - *not* inside
Gunicorn workers::

    python -m app.scheduler.runner            # loop forever
    python -m app.scheduler.runner --once     # single cycle (cron / manual)

Safety properties
-----------------
* Idempotent: unique index on ``(subscription_id, delivery_date, order_id)``
  prevents duplicate daily deliveries even if two runners overlap.
* Self-healing: ``generated_through`` cursors let the runner catch up on any
  missed days after downtime.
* A short-lived lease in the ``locks`` collection stops two runner processes
  from doing duplicate work.
"""
import argparse
import logging
import os
import signal
import socket
import time
from datetime import timedelta

from flask import current_app
from pymongo.errors import DuplicateKeyError

from ..db import db
from ..services import subscriptions as sub_svc
from ..utils.timeutils import utcnow

log = logging.getLogger("scheduler")
LOCK_ID = "subscription-scheduler"


def _acquire_lock(ttl_seconds):
    holder = f"{socket.gethostname()}:{os.getpid()}"
    now = utcnow()
    db().locks.delete_many({"_id": LOCK_ID, "expires_at": {"$lt": now}})
    try:
        db().locks.insert_one({"_id": LOCK_ID, "holder": holder, "acquired_at": now,
                               "expires_at": now + timedelta(seconds=ttl_seconds)})
        return True
    except DuplicateKeyError:
        return False


def _release_lock():
    holder = f"{socket.gethostname()}:{os.getpid()}"
    db().locks.delete_one({"_id": LOCK_ID, "holder": holder})


def run_cycle(ttl_seconds=600):
    """One idempotent generation cycle.  Safe to call from anywhere."""
    if not _acquire_lock(ttl_seconds):
        log.info("Another scheduler instance holds the lease - skipping this cycle")
        return {"skipped": True}
    try:
        summary = sub_svc.generate_all()
        db().settings.update_one(
            {"_id": "scheduler_status"},
            {"$set": {"last_run_at": utcnow(), "last_summary": summary, "host": socket.gethostname()}},
            upsert=True,
        )
        log.info("Scheduler cycle complete: %s", summary)
        return summary
    finally:
        _release_lock()


def main():
    parser = argparse.ArgumentParser(description="Laadli Enterprises subscription scheduler")
    parser.add_argument("--once", action="store_true", help="run a single cycle and exit")
    args = parser.parse_args()

    from .. import create_app

    app = create_app()
    interval = app.config["SCHEDULER_INTERVAL_SECONDS"]
    stop = {"flag": False}

    def _stop(*_):
        stop["flag"] = True

    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)

    with app.app_context():
        if args.once:
            run_cycle()
            return
        log.info("Scheduler started (interval %ss). Catching up on missed days...", interval)
        while not stop["flag"]:
            try:
                run_cycle()
            except Exception:  # never die because of one bad cycle
                log.exception("Scheduler cycle failed")
            for _ in range(interval):
                if stop["flag"]:
                    break
                time.sleep(1)
        log.info("Scheduler stopped")


if __name__ == "__main__":
    main()
