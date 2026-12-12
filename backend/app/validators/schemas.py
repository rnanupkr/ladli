"""Pydantic request schemas.  All API input passes through these."""
import re
from datetime import date
from typing import Annotated, Dict, List, Literal, Optional

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, field_validator

# ---------------------------------------------------------------- primitives

MOBILE_RE = re.compile(r"^[6-9]\d{9}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
USERNAME_RE = re.compile(r"^[a-z][a-z0-9._-]{2,29}$")
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def normalize_mobile(value: str) -> str:
    digits = re.sub(r"[\s\-()]", "", str(value))
    if digits.startswith("+91"):
        digits = digits[3:]
    elif digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    elif digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    if not MOBILE_RE.match(digits):
        raise ValueError("Enter a valid 10-digit Indian mobile number")
    return digits


def _clean(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def _email(value: Optional[str]) -> Optional[str]:
    if value is None or str(value).strip() == "":
        return None
    value = str(value).strip().lower()
    if not EMAIL_RE.match(value) or len(value) > 120:
        raise ValueError("Enter a valid email address")
    return value


def _time(value: str) -> str:
    if not TIME_RE.match(str(value)):
        raise ValueError("Time must be in HH:MM (24-hour) format")
    return str(value)


def normalize_username(value: str) -> str:
    v = str(value).strip().lower()
    if not USERNAME_RE.match(v):
        raise ValueError("Username must be 3-30 characters, start with a letter and use only letters, digits, '.', '_' or '-'")
    return v


Mobile = Annotated[str, AfterValidator(normalize_mobile)]
Username = Annotated[str, AfterValidator(normalize_username)]
Email = Annotated[Optional[str], AfterValidator(_email)]
TimeStr = Annotated[str, AfterValidator(_time)]
ObjId = Annotated[str, Field(min_length=24, max_length=24, pattern=r"^[0-9a-fA-F]{24}$")]


class Base(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


# ---------------------------------------------------------------- shared

class AddressIn(Base):
    house_no: str = Field(min_length=1, max_length=50)
    colony: str = Field(min_length=2, max_length=120)
    floor: str = Field(min_length=1, max_length=20)
    building: Optional[str] = Field(default=None, max_length=120)
    landmark: Optional[str] = Field(default=None, max_length=160)
    city: str = Field(default="Jaipur", min_length=2, max_length=60)
    pincode: Optional[str] = Field(default=None)
    area_id: Optional[ObjId] = None

    @field_validator("house_no", "colony", "floor", "building", "landmark", "city", mode="before")
    @classmethod
    def clean(cls, v):
        return _clean(v) if isinstance(v, str) else v

    @field_validator("pincode")
    @classmethod
    def pin(cls, v):
        if v in (None, ""):
            return None
        if not re.match(r"^\d{6}$", v):
            raise ValueError("PIN code must be 6 digits")
        return v

    @field_validator("building", "landmark")
    @classmethod
    def empty_to_none(cls, v):
        return v or None


class SavedAddressIn(AddressIn):
    label: str = Field(default="Home", min_length=1, max_length=40)
    is_default: bool = False


class CustomerIn(Base):
    name: str = Field(min_length=2, max_length=100)
    mobile: Mobile
    email: Email = None

    @field_validator("name", mode="before")
    @classmethod
    def clean_name(cls, v):
        return _clean(v) if isinstance(v, str) else v


class ItemIn(Base):
    product_id: ObjId
    quantity: int = Field(ge=1, le=500)


# ---------------------------------------------------------------- orders

class OrderCreateIn(Base):
    customer: CustomerIn
    address: AddressIn
    items: List[ItemIn] = Field(min_length=1, max_length=20)
    delivery_date: date
    delivery_time: TimeStr
    instructions: Optional[str] = Field(default=None, max_length=500)

    @field_validator("items")
    @classmethod
    def unique_products(cls, items):
        ids = [i.product_id for i in items]
        if len(ids) != len(set(ids)):
            raise ValueError("Each product may appear only once")
        return items


class SubscriptionItemIn(Base):
    product_id: ObjId
    quantity: int = Field(ge=0, le=200)


class SubscriptionCreateIn(Base):
    customer: Optional[CustomerIn] = None
    address: AddressIn
    items: List[SubscriptionItemIn] = Field(min_length=1, max_length=20)
    start_date: date
    preferred_time: TimeStr
    instructions: Optional[str] = Field(default=None, max_length=500)

    @field_validator("items")
    @classmethod
    def at_least_one(cls, items):
        if not any(i.quantity > 0 for i in items):
            raise ValueError("Select a quantity for at least one product")
        ids = [i.product_id for i in items]
        if len(ids) != len(set(ids)):
            raise ValueError("Each product may appear only once")
        return items


class SubscriptionUpdateIn(Base):
    address: Optional[AddressIn] = None
    items: Optional[List[SubscriptionItemIn]] = None
    preferred_time: Optional[TimeStr] = None
    end_date: Optional[date] = None
    instructions: Optional[str] = Field(default=None, max_length=500)


class ReasonIn(Base):
    reason: str = Field(min_length=3, max_length=500)


class OptionalReasonIn(Base):
    reason: Optional[str] = Field(default=None, max_length=500)


class TrackPaymentIn(Base):
    transaction_ref: Optional[str] = Field(default=None, max_length=40)

    @field_validator("transaction_ref")
    @classmethod
    def utr(cls, v):
        if v in (None, ""):
            return None
        v = v.strip().upper()
        if not re.match(r"^[A-Z0-9\-_/]{6,40}$", v):
            raise ValueError("Transaction reference must be 6-40 letters/digits")
        return v


# ---------------------------------------------------------------- auth

class StaffLoginIn(Base):
    identifier: str = Field(min_length=2, max_length=120)  # login IDs may be 2 letters
    password: str = Field(min_length=1, max_length=200)


class OtpRequestIn(Base):
    mobile: Mobile
    purpose: Literal["login", "register"] = "login"


class OtpVerifyIn(Base):
    mobile: Mobile
    otp: str = Field(pattern=r"^\d{6}$")
    purpose: Literal["login", "register"] = "login"
    name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    email: Email = None


class CustomerRegisterIn(Base):
    name: str = Field(min_length=2, max_length=100)
    mobile: Mobile
    username: Optional[Username] = None
    email: Email = None
    password: str = Field(min_length=1, max_length=128)       # minimum length is configurable (CUSTOMER_PASSWORD_MIN_LENGTH)


class CustomerLoginIn(Base):
    identifier: str = Field(min_length=3, max_length=120)      # mobile number or username
    password: str = Field(min_length=1, max_length=200)


class ChangePasswordIn(Base):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=1, max_length=128)   # role specific minimum enforced in the route


class ProfileUpdateIn(Base):
    name: str = Field(min_length=2, max_length=100)
    email: Email = None


# ---------------------------------------------------------------- admin

Price = Annotated[float, Field(gt=0, le=100000)]


class ProductIn(Base):
    name: str = Field(min_length=2, max_length=80)
    description: str = Field(default="", max_length=400)
    price: Price
    area_prices: Dict[ObjId, Price] = Field(default_factory=dict)
    available: bool = True
    display_order: int = Field(default=1, ge=0, le=999)
    image_file_id: Optional[ObjId] = None
    unit: str = Field(default="can", max_length=20)


class ProductUpdateIn(Base):
    name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    description: Optional[str] = Field(default=None, max_length=400)
    price: Optional[float] = Field(default=None, gt=0, le=100000)
    area_prices: Optional[Dict[ObjId, Price]] = None
    available: Optional[bool] = None
    display_order: Optional[int] = Field(default=None, ge=0, le=999)
    image_file_id: Optional[ObjId] = None
    unit: Optional[str] = Field(default=None, max_length=20)


class AreaIn(Base):
    name: str = Field(min_length=2, max_length=60)
    active: bool = True
    display_order: int = Field(default=0, ge=0, le=999)
    prices: Dict[ObjId, Price] = Field(default_factory=dict)

    @field_validator("name", mode="before")
    @classmethod
    def clean(cls, v):
        return _clean(v) if isinstance(v, str) else v


class AreaUpdateIn(Base):
    name: Optional[str] = Field(default=None, min_length=2, max_length=60)
    active: Optional[bool] = None
    display_order: Optional[int] = Field(default=None, ge=0, le=999)
    prices: Optional[Dict[ObjId, Price]] = None

    @field_validator("name", mode="before")
    @classmethod
    def clean(cls, v):
        return _clean(v) if isinstance(v, str) else v


VEHICLES = ("Auto", "Scooty", "Bike", "Cycle", "Other")
Vehicle = Literal["Auto", "Scooty", "Bike", "Cycle", "Other"]
EMPLOYEE_MIN_PASSWORD = 4


def _login_id(value: str) -> str:
    """Login IDs are all small letters, without spaces."""
    v = re.sub(r"\s+", "", str(value)).lower()
    if not re.match(r"^[a-z0-9_\-]{2,20}$", v):
        raise ValueError("Login ID: 2 to 20 letters or digits")
    return v


LoginId = Annotated[str, AfterValidator(_login_id)]


class EmployeeCreateIn(Base):
    full_name: str = Field(min_length=2, max_length=100)
    employee_code: LoginId
    password: str = Field(min_length=EMPLOYEE_MIN_PASSWORD, max_length=128)
    # Shown to others instead of the person's own number. Empty = the owner's number from Settings.
    contact_number: Optional[Mobile] = None
    # The person's private number is optional and only the admin ever sees it.
    mobile: Optional[Mobile] = None
    duty_start: Optional[TimeStr] = None
    duty_end: Optional[TimeStr] = None
    vehicle: Optional[Vehicle] = None
    capacity: Optional[int] = Field(default=None, ge=1, le=500)
    address: Optional[str] = Field(default=None, max_length=300)
    joining_date: Optional[date] = None
    # Only the admin ever sees these two (Employee Management).  Never part of any delivery or assignment screen.
    monthly_salary: Optional[float] = Field(default=None, ge=0, le=10_000_000)
    leaving_date: Optional[date] = None
    employment_status: Literal["ACTIVE", "ON_LEAVE", "INACTIVE"] = "ACTIVE"


class EmployeeUpdateIn(Base):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    contact_number: Optional[Mobile] = None
    mobile: Optional[Mobile] = None
    duty_start: Optional[TimeStr] = None
    duty_end: Optional[TimeStr] = None
    vehicle: Optional[Vehicle] = None
    capacity: Optional[int] = Field(default=None, ge=1, le=500)
    address: Optional[str] = Field(default=None, max_length=300)
    joining_date: Optional[date] = None
    monthly_salary: Optional[float] = Field(default=None, ge=0, le=10_000_000)
    leaving_date: Optional[date] = None
    employment_status: Optional[Literal["ACTIVE", "ON_LEAVE", "INACTIVE"]] = None


class PasswordResetIn(Base):
    new_password: str = Field(min_length=EMPLOYEE_MIN_PASSWORD, max_length=128)


class OrderConfirmIn(Base):
    # Optional: give the delivery to this person right when approving.
    employee_id: Optional[ObjId] = None
    # Without verified payment the admin must explicitly authorise credit / COD.
    authorization: Optional[Literal["CREDIT", "PAY_ON_DELIVERY"]] = None
    reason: Optional[str] = Field(default=None, max_length=500)


class OrderScheduleIn(Base):
    delivery_date: date
    delivery_time: TimeStr


class PaymentVerifyIn(Base):
    verified_amount: float = Field(gt=0)
    transaction_ref: Optional[str] = Field(default=None, max_length=40)
    note: Optional[str] = Field(default=None, max_length=300)


class PaymentRecordIn(Base):
    ref_type: Literal["ORDER", "DELIVERY"]
    ref_id: ObjId
    amount: float = Field(gt=0)
    method: Literal["UPI", "CASH", "BANK", "OTHER"] = "CASH"
    transaction_ref: Optional[str] = Field(default=None, max_length=40)
    note: Optional[str] = Field(default=None, max_length=300)


class SuggestIn(Base):
    delivery_ids: List[ObjId] = Field(min_length=1, max_length=200)


class AssignIn(Base):
    delivery_ids: List[ObjId] = Field(min_length=1, max_length=200)
    employee_id: ObjId


class AdminSubscriptionApproveIn(Base):
    start_date: Optional[date] = None
    end_date: Optional[date] = None


class SubscriptionCancelIn(Base):
    reason: str = Field(min_length=3, max_length=500)
    effective: Optional[Literal["IMMEDIATE", "NEXT_DAY"]] = None


class SettingsIn(Base):
    business_name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    business_address: Optional[str] = Field(default=None, max_length=300)
    contact_number: Optional[str] = Field(default=None, max_length=20)
    whatsapp_number: Optional[str] = Field(default=None, max_length=20)
    upi_id: Optional[str] = Field(default=None, max_length=80)
    upi_payee_name: Optional[str] = Field(default=None, max_length=80)
    payment_instructions: Optional[str] = Field(default=None, max_length=600)
    logo_file_id: Optional[ObjId] = None
    timezone: Optional[str] = Field(default=None, max_length=60)
    lead_time_minutes: Optional[int] = Field(default=None, ge=0, le=7 * 24 * 60)
    booking_horizon_days: Optional[int] = Field(default=None, ge=1, le=365)
    max_quantity_per_item: Optional[int] = Field(default=None, ge=1, le=1000)
    customer_cancel_cutoff_minutes: Optional[int] = Field(default=None, ge=0, le=7 * 24 * 60)
    allow_customer_cancel_pending: Optional[bool] = None
    subscription_cancel_effective: Optional[Literal["IMMEDIATE", "NEXT_DAY"]] = None

    @field_validator("upi_id")
    @classmethod
    def upi(cls, v):
        if v in (None, ""):
            return v
        if not re.match(r"^[A-Za-z0-9.\-_]{2,256}@[A-Za-z]{2,64}$", v):
            raise ValueError("Enter a valid UPI ID, e.g. name@bank")
        return v

    @field_validator("whatsapp_number", "contact_number")
    @classmethod
    def phone(cls, v):
        if v in (None, ""):
            return v
        digits = re.sub(r"\D", "", v)
        if not 10 <= len(digits) <= 13:
            raise ValueError("Enter a valid phone number")
        return v

    @field_validator("timezone")
    @classmethod
    def tz(cls, v):
        if v is None:
            return v
        from zoneinfo import ZoneInfo

        try:
            ZoneInfo(v)
        except Exception:
            raise ValueError("Unknown timezone")
        return v


# ------------------------------------------------- instant orders (admin takes the order himself)

class InstantCustomerIn(Base):
    name: str = Field(min_length=2, max_length=100)
    mobile: Mobile
    area_id: ObjId
    house_no: str = Field(min_length=1, max_length=80)      # house / shop / building - the main line of the address
    floor: Optional[str] = Field(default=None, max_length=20)
    colony: Optional[str] = Field(default=None, max_length=120)
    landmark: Optional[str] = Field(default=None, max_length=160)
    note: Optional[str] = Field(default=None, max_length=300)
    active: bool = True

    @field_validator("name", "house_no", "floor", "colony", "landmark", "note", mode="before")
    @classmethod
    def clean(cls, v):
        return (_clean(v) or None) if isinstance(v, str) else v


class InstantCustomerUpdateIn(Base):
    name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    mobile: Optional[Mobile] = None
    area_id: Optional[ObjId] = None
    house_no: Optional[str] = Field(default=None, min_length=1, max_length=80)
    floor: Optional[str] = Field(default=None, max_length=20)
    colony: Optional[str] = Field(default=None, max_length=120)
    landmark: Optional[str] = Field(default=None, max_length=160)
    note: Optional[str] = Field(default=None, max_length=300)
    active: Optional[bool] = None

    @field_validator("name", "house_no", "floor", "colony", "landmark", "note", mode="before")
    @classmethod
    def clean(cls, v):
        return (_clean(v) or None) if isinstance(v, str) else v


PAYMENT_MODES = ("CASH_ON_DELIVERY", "UPI_ON_DELIVERY", "PAID_CASH", "PAID_UPI")


class InstantItemIn(Base):
    product_id: ObjId
    quantity: int = Field(ge=1, le=500)
    # Optional: the price per can for this order only. Empty = the normal price of the customer's area.
    unit_price: Optional[float] = Field(default=None, ge=0, le=100000)


class InstantOrderIn(Base):
    customer_id: ObjId
    items: List[InstantItemIn] = Field(min_length=1, max_length=20)
    delivery_date: date
    delivery_time: TimeStr
    payment_mode: Literal["CASH_ON_DELIVERY", "UPI_ON_DELIVERY", "PAID_CASH", "PAID_UPI"] = "CASH_ON_DELIVERY"
    employee_id: Optional[ObjId] = None
    instructions: Optional[str] = Field(default=None, max_length=500)

    @field_validator("items")
    @classmethod
    def unique_products(cls, items):
        ids = [i.product_id for i in items]
        if len(ids) != len(set(ids)):
            raise ValueError("Each product may appear only once")
        return items


class SlotSuggestIn(Base):
    delivery_date: date
    delivery_time: TimeStr
    cans: int = Field(ge=1, le=2000)


# ------------------------------------------------- staff attendance, leave, holidays, salary (admin only)

MONTH_RE = r"^\d{4}-(0[1-9]|1[0-2])$"


class AttendanceEntryIn(Base):
    employee_id: ObjId
    status: Literal["PRESENT", "HALF_DAY", "ABSENT"]
    arrival_time: Optional[TimeStr] = None
    note: Optional[str] = Field(default=None, max_length=200)

    @field_validator("arrival_time", "note", mode="before")
    @classmethod
    def blank_is_none(cls, v):
        return None if isinstance(v, str) and not v.strip() else v


class AttendanceDayIn(Base):
    day: date
    entries: List[AttendanceEntryIn] = Field(min_length=1, max_length=300)
    # A past day is only written when the admin has confirmed twice.
    confirm_past_1: bool = False
    confirm_past_2: bool = False


class LeaveIn(Base):
    employee_id: ObjId
    from_date: date
    to_date: Optional[date] = None
    reason: str = Field(min_length=3, max_length=300)
    confirm_past_1: bool = False
    confirm_past_2: bool = False

    @field_validator("reason", mode="before")
    @classmethod
    def clean_reason(cls, v):
        return _clean(v) if isinstance(v, str) else v


class LeaveCancelIn(Base):
    confirm_past_1: bool = False
    confirm_past_2: bool = False


class HolidayIn(Base):
    holiday_date: date
    name: str = Field(min_length=2, max_length=80)

    @field_validator("name", mode="before")
    @classmethod
    def clean_name(cls, v):
        return _clean(v) if isinstance(v, str) else v


class HrSettingsIn(Base):
    weekly_off_days: Optional[List[int]] = Field(default=None, max_length=7)
    grace_minutes: Optional[int] = Field(default=None, ge=0, le=240)
    salary_start_month: Optional[str] = Field(default=None, pattern=MONTH_RE)

    @field_validator("weekly_off_days")
    @classmethod
    def days(cls, v):
        if v is not None and any(d < 0 or d > 6 for d in v):
            raise ValueError("Days must be 0 (Monday) to 6 (Sunday)")
        return v


class SalaryPayIn(Base):
    employee_id: ObjId
    month: str = Field(pattern=MONTH_RE)
    mode: Literal["CASH", "UPI", "BANK", "OTHER"]
    amount: float = Field(ge=0)        # the amount the admin saw on the screen; the server checks it is still the same
    reference: Optional[str] = Field(default=None, max_length=60)
    note: Optional[str] = Field(default=None, max_length=300)

    @field_validator("reference", "note", mode="before")
    @classmethod
    def blank_is_none(cls, v):
        return None if isinstance(v, str) and not v.strip() else v


class SalaryVoidIn(Base):
    reason: str = Field(min_length=3, max_length=300)
    confirm_past_1: bool = False
    confirm_past_2: bool = False
