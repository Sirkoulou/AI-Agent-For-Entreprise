import sqlite3
from app.config import get_settings


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(get_settings().sqlite_path, timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 30000")
    return conn
