from __future__ import annotations

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, field_validator, model_validator


class DepartmentIn(BaseModel):
    code: str
    name: str
    head_employee_id: int | None = None


class DepartmentUpdateIn(BaseModel):
    code: str | None = None
    name: str | None = None
    head_employee_id: int | None = None
    active: bool | None = None


class DepartmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    code: str
    name: str
    active: bool


class EmployeeIn(BaseModel):
    code: str
    name: str
    department_id: int | None = None
    manager_id: int | None = None
    phone: str | None = None
    email: str | None = None


class EmployeeUpdateIn(BaseModel):
    code: str | None = None
    name: str | None = None
    department_id: int | None = None
    manager_id: int | None = None
    phone: str | None = None
    email: str | None = None
    active: bool | None = None


class EmployeeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    code: str
    name: str
    department_id: int | None
    active: bool


class UserCreateIn(BaseModel):
    username: str
    password: str
    employee_id: int | None = None
    role_code: str


class UserUpdateIn(BaseModel):
    username: str | None = None
    password: str | None = None
    employee_id: int | None = None
    role_code: str | None = None
    active: bool | None = None


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    username: str
    employee_id: int | None
    role_id: int
    active: bool


# --- Shift / biometric attendance schemas ---


class ShiftIn(BaseModel):
    code: str
    name: str
    start_time: str   # "HH:MM"
    end_time: str     # "HH:MM"
    is_night_shift: bool = False
    grace_late_minutes: int = 0
    grace_early_out_minutes: int = 0
    overtime_threshold_minutes: int = 0
    applies_mon: bool = True
    applies_tue: bool = True
    applies_wed: bool = True
    applies_thu: bool = True
    applies_fri: bool = True
    applies_sat: bool = False
    applies_sun: bool = False
    active: bool = True

    @field_validator("start_time", "end_time")
    @classmethod
    def _valid_time(cls, value: str) -> str:
        try:
            datetime.strptime(value, "%H:%M")
        except ValueError as exc:
            raise ValueError("Use HH:MM (24-hour)") from exc
        return value

    @model_validator(mode="after")
    def _valid_windows(self):
        for field in (
            "grace_late_minutes",
            "grace_early_out_minutes",
            "overtime_threshold_minutes",
        ):
            if getattr(self, field) < 0:
                raise ValueError(f"{field} cannot be negative")
        return self


class ShiftOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    code: str
    name: str
    start_time: str
    end_time: str
    is_night_shift: bool
    grace_late_minutes: int
    grace_early_out_minutes: int
    overtime_threshold_minutes: int
    applies_mon: bool
    applies_tue: bool
    applies_wed: bool
    applies_thu: bool
    applies_fri: bool
    applies_sat: bool
    applies_sun: bool
    active: bool


class EmployeeShiftIn(BaseModel):
    employee_id: int
    shift_id: int
    effective_from: date
    effective_to: date | None = None
    is_primary: bool = True

    @model_validator(mode="after")
    def _valid_window(self):
        if self.effective_to and self.effective_to < self.effective_from:
            raise ValueError("effective_to cannot be before effective_from")
        return self


class EmployeeShiftOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    employee_id: int
    shift_id: int
    effective_from: date
    effective_to: date | None
    is_primary: bool


class BiometricPunchIn(BaseModel):
    employee_code: str
    punch_at: str   # ISO-8601
    punch_type: str  # IN | OUT
    device_id: str | None = None
    source: str = "biometric"

    @field_validator("punch_at")
    @classmethod
    def _valid_timestamp(cls, value: str) -> str:
        try:
            datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError as exc:
            raise ValueError("punch_at must be ISO-8601") from exc
        return value

    @field_validator("punch_type")
    @classmethod
    def _valid_type(cls, value: str) -> str:
        normalized = value.upper()
        if normalized not in {"IN", "OUT"}:
            raise ValueError("punch_type must be IN or OUT")
        return normalized


class BiometricPunchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    employee_code: str
    punch_at: datetime
    punch_type: str
    device_id: str | None
    source: str
    processed: bool
    processed_at: datetime | None
    error: str | None
    attendance_id: int | None


class AttendanceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    work_date: date
    shift_id: int | None
    scheduled_in: datetime | None
    scheduled_out: datetime | None
    check_in: datetime | None
    check_out: datetime | None
    late_minutes: int
    early_out_minutes: int
    overtime_minutes: int
    status: str
    note: str = ""
    source: str
    bio_device_id: str | None
    minutes: int | None


