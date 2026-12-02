import os
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
from urllib.parse import urlsplit
from dotenv import load_dotenv

load_dotenv()
ROOT = Path(__file__).resolve().parents[1]
DB_URL = os.getenv("DATABASE_URL", "sqlite:///./finwise.sqlite3")
APP_URL = os.getenv("APP_URL", "http://127.0.0.1:8000").rstrip("/")
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"
APP_ORIGIN = urlsplit(APP_URL)
if (APP_ORIGIN.scheme not in {"http", "https"} or not APP_ORIGIN.hostname or
        APP_ORIGIN.username or APP_ORIGIN.password or APP_ORIGIN.path or APP_ORIGIN.query or APP_ORIGIN.fragment):
    raise RuntimeError("APP_URL must be an HTTP(S) origin with no path or credentials")
LOCAL_APP = APP_ORIGIN.hostname in {"127.0.0.1", "localhost", "::1"}
if not LOCAL_APP and (APP_ORIGIN.scheme != "https" or not COOKIE_SECURE):
    raise RuntimeError("Public APP_URL requires HTTPS and COOKIE_SECURE=true")
MODEL_DIR = Path(os.getenv("MODEL_DIR", str(ROOT / ".model")))
DEMO_ENABLED = os.getenv("DEMO_ENABLED", "true").lower() == "true"
APP_ZONE = ZoneInfo(os.getenv("APP_TIMEZONE", "Asia/Kolkata"))

def ledger_today():
    return datetime.now(APP_ZONE).date()

