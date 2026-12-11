"""Delivery scheduling rules (validated server-side)."""
from datetime import date, datetime, timedelta

from ..utils.http import ApiError
from ..utils.timeutils import (fmt_date, local_to_utc, parse_date, parse_time,
                               to_local, today_local, utcnow)
from .core import get_settings


def _floor_minute(dt: datetime) -> datetime:
    return dt.replace(second=0, microsecond=0)


def earliest_slot(settings=None):
    """The default / earliest customer delivery slot (now + lead time)."""
    settings = settings or get_settings()
    tzname = settings["timezone"]
    now = utcnow()
    earliest_utc = now + timedelta(minutes=settings["lead_time_minutes"])
    # Minute precision.  Round *up* so the default is never earlier than the lead time.
    if earliest_utc.second or earliest_utc.microsecond:
        earliest_utc = _floor_minute(earliest_utc) + timedelta(minutes=1)
    local = to_local(earliest_utc, tzname)
    latest_local_date = today_local(tzname) + timedelta(days=settings["booking_horizon_days"])
    return {
        "server_time": now,
        "earliest_at": earliest_utc,
        "default_date": local.date().isoformat(),
        "default_time": local.strftime("%H:%M"),
        "min_date": local.date().isoformat(),
        "max_date": latest_local_date.isoformat(),
        "lead_time_minutes": settings["lead_time_minutes"],
        "booking_horizon_days": settings["booking_horizon_days"],
        "timezone": tzname,
    }


def validate_customer_slot(delivery_date: date, delivery_time: str, settings=None):
    """Validate a customer chosen slot.  Returns (utc datetime, date iso, time str)."""
    settings = settings or get_settings()
    tzname = settings["timezone"]
    t = parse_time(delivery_time)
    delivery_at = local_to_utc(delivery_date, t, tzname)
    now = utcnow()
    earliest = _floor_minute(now + timedelta(minutes=settings["lead_time_minutes"]))
    if delivery_at < earliest:
        hours = settings["lead_time_minutes"] / 60
        lead = f"{hours:g} hours" if hours >= 1 else f"{settings['lead_time_minutes']} minutes"
        raise ApiError(
            "INVALID_DELIVERY_SLOT",
            f"Delivery must be scheduled at least {lead} from now",
            422,
            [{"field": "delivery_time", "message": f"Earliest available slot is later than the selected time"}],
        )
    latest_date = today_local(tzname) + timedelta(days=settings["booking_horizon_days"])
    if delivery_date > latest_date:
        raise ApiError(
            "INVALID_DELIVERY_SLOT",
            f"Delivery cannot be booked more than {settings['booking_horizon_days']} days ahead "
            f"(latest {fmt_date(latest_date)})",
            422,
            [{"field": "delivery_date", "message": "Date is too far in the future"}],
        )
    return delivery_at, delivery_date.isoformat(), delivery_time


def admin_slot(delivery_date: date, delivery_time: str, settings=None):
    """Admin may override lead time / horizon, but the slot must be a real datetime."""
    settings = settings or get_settings()
    t = parse_time(delivery_time)
    return local_to_utc(delivery_date, t, settings["timezone"]), delivery_date.isoformat(), delivery_time


def validate_subscription_start(start_date: date, preferred_time: str, settings=None):
    settings = settings or get_settings()
    return validate_customer_slot(start_date, preferred_time, settings)
