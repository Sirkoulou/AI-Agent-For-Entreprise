import pytest
from pydantic import ValidationError
from app.config import Settings


def test_defaults(monkeypatch):
    monkeypatch.delenv("SOFT_DELETE_DAYS", raising=False)
    s = Settings(_env_file=None)
    assert s.app_port == 8501
    assert s.env in ("prod", "dev", "test")
    assert s.reactivation_window_hours == 48
    assert s.soft_delete_days == 30
    assert s.chroma_collection == "ai_entreprise_kb"
    assert s.account_validity_value == 3
    assert s.account_validity_unit == "months"
    assert s.llm_temperature == 0.4
    assert s.llm_top_p == 0.9
    assert s.llm_repeat_penalty == 1.1
    assert s.llm_max_tokens == 1024
    assert s.rag_confidence_threshold == 0.6
    assert s.notification_toast_repeat_minutes == 5


def test_validation_email():
    with pytest.raises(ValidationError):
        Settings(admin_email="invalid_email")


def test_validation_port():
    with pytest.raises(ValidationError):
        Settings(app_port=70000)
    with pytest.raises(ValidationError):
        Settings(app_port=0)


def test_validation_chunk_overlap():
    with pytest.raises(ValidationError):
        Settings(chunk_size=500, chunk_overlap=500)
    with pytest.raises(ValidationError):
        Settings(chunk_size=500, chunk_overlap=600)


def test_validation_llm_ranges():
    with pytest.raises(ValidationError):
        Settings(llm_temperature=1.5)
    with pytest.raises(ValidationError):
        Settings(llm_top_p=-0.1)
    with pytest.raises(ValidationError):
        Settings(llm_repeat_penalty=0.5)
    with pytest.raises(ValidationError):
        Settings(llm_max_tokens=64)


def test_validation_notification_toast_repeat_minutes():
    assert Settings(notification_toast_repeat_minutes=10).notification_toast_repeat_minutes == 10
    with pytest.raises(ValidationError):
        Settings(notification_toast_repeat_minutes=0)
