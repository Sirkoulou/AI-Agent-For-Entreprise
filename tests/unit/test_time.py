from datetime import datetime, timezone
from types import SimpleNamespace

from app.services import time


def test_system_timezone_accepts_an_iana_timezone(monkeypatch):
    monkeypatch.setattr(
        time,
        "get_settings",
        lambda: SimpleNamespace(tz="Africa/Douala"),
    )

    converted = time.to_system_time(datetime(2026, 12, 14, 12, tzinfo=timezone.utc))

    assert converted.isoformat() == "2026-12-14T13:00:00+01:00"


def test_system_timezone_falls_back_to_container_localtime(monkeypatch):
    monkeypatch.setattr(
        time,
        "get_settings",
        lambda: SimpleNamespace(tz="/etc/localtime"),
    )
    local_timezone = datetime.now().astimezone().tzinfo

    assert time.system_timezone() == local_timezone


def test_system_now_is_aware_and_uses_the_current_clock():
    current = time.system_now()

    assert current.tzinfo is not None
    assert abs((current - datetime.now(current.tzinfo)).total_seconds()) < 2
