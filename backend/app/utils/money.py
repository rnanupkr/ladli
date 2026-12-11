"""Money helpers.  All amounts are INR, computed with Decimal and stored as
floats rounded to two decimal places."""
from decimal import ROUND_HALF_UP, Decimal


def to_decimal(value) -> Decimal:
    if isinstance(value, Decimal):
        return value
    return Decimal(str(value or 0))


def q2(value) -> Decimal:
    return to_decimal(value).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def money(value) -> float:
    return float(q2(value))


def same_amount(a, b) -> bool:
    return abs(q2(a) - q2(b)) < Decimal("0.005")
