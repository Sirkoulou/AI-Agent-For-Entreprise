"""Clock and timezone helpers used for user-facing local times."""
from __future__ import annotations

from datetime import datetime, timezone, tzinfo
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.config import get_settings


_SYSTEM_TIMEZONE_VALUES = {"", "local", "system", "/etc/localtime"}


def system_timezone() -> tzinfo:
    """Return the configured timezone, or the container's system timezone.

    Docker mounts ``/etc/localtime`` from the host, so the system fallback
    follows the machine timezone without hard-coding a region or an offset.
    """
    configured = get_settings().tz.strip()
    if configured.lower() in _SYSTEM_TIMEZONE_VALUES:
        return datetime.now().astimezone().tzinfo or timezone.utc

    zone_name = configured
    zoneinfo_prefix = "/usr/share/zoneinfo/"
    if zone_name.startswith(zoneinfo_prefix):
        zone_name = zone_name[len(zoneinfo_prefix) :]
    try:
        return ZoneInfo(zone_name)
    except (ZoneInfoNotFoundError, ValueError):
        return datetime.now().astimezone().tzinfo or timezone.utc


def to_system_time(value: datetime) -> datetime:
    """Convert an instant to the configured/system local timezone."""
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(system_timezone())


def system_now() -> datetime:
    """Return the current system time as an aware datetime."""
    return datetime.now(system_timezone()).replace(microsecond=0)
