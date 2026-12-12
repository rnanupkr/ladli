"""Time helpers.

* Timestamps are stored in MongoDB as *naive UTC* datetimes.
* Business scheduling (delivery dates / times) uses the business timezone
  (default Asia/Kolkata).  Delivery dates are stored as ISO ``YYYY-MM-DD``
  strings (local business date) and times as ``HH:MM``.
"""
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from .http import ApiError

DEFAULT_TZ = "Asia/Kolkata"


class InvalidDate(ApiError, ValueError):
    """A date that is not YYYY-MM-DD.  Still a ValueError for callers that catch that; answered as a 422."""

    def __init__(self, value):
        super().__init__("VALIDATION_ERROR", "Date must look like 2026-12-31", 422,
                         [{"field": "date", "message": f"'{str(value)[:20]}' is not a date"}])

_now_override = None


def set_now(value):
    """Freeze the clock (tests only).  ``value`` is a naive UTC datetime or callable."""
    global _now_override
    _now_override = value


def clear_now():
    set_now(None)


def utcnow() -> datetime:
    if _now_override is not None:
        v = _now_override() if callable(_now_override) else _now_override
        return v
    return datetime.now(timezone.utc).replace(tzinfo=None)


def tzinfo(name=None) -> ZoneInfo:
    return ZoneInfo(name or DEFAULT_TZ)


def to_local(dt: datetime, tzname=None) -> datetime:
    return dt.replace(tzinfo=timezone.utc).astimezone(tzinfo(tzname))


def local_to_utc(d: date, t: time, tzname=None) -> datetime:
    local = datetime.combine(d, t).replace(tzinfo=tzinfo(tzname))
    return local.astimezone(timezone.utc).replace(tzinfo=None)


def today_local(tzname=None) -> date:
    return to_local(utcnow(), tzname).date()


def parse_date(value) -> date:
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    try:
        return date.fromisoformat(str(value))
    except (ValueError, TypeError):
        raise InvalidDate(value) from None


def parse_time(value) -> time:
    if isinstance(value, time):
        return value
    parts = str(value).split(":")
    return time(int(parts[0]), int(parts[1]))


def iso_date(d) -> str:
    return parse_date(d).isoformat()


def day_bounds_utc(d: date, tzname=None):
    """UTC [start, end) of a local business day."""
    start = local_to_utc(d, time(0, 0), tzname)
    end = local_to_utc(d + timedelta(days=1), time(0, 0), tzname)
    return start, end


def fmt_date(d) -> str:
    """DD-MM-YYYY"""
    return parse_date(d).strftime("%d-%m-%Y")


def fmt_time_12h(t) -> str:
    return parse_time(t).strftime("%I:%M %p")
