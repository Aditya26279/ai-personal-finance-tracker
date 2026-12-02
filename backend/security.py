import hashlib
import os
import secrets
import smtplib
import ssl
import tempfile
import threading
import time
from collections import defaultdict, deque
from email.errors import MessageError
from email.headerregistry import Address
from email.message import EmailMessage

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import Depends, HTTPException, Request, Response
from sqlalchemy import delete, select
from .config import APP_URL, APP_ZONE, COOKIE_SECURE, LOCAL_APP, ROOT
from .db import Account, Session, SessionToken, Settings, User

COOKIE = "finwise_session"
TTL = 7 * 86400
hasher = PasswordHasher()
dummy_hash = hasher.hash(secrets.token_urlsafe(32))
buckets = defaultdict(deque)
rate_lock = threading.Lock()

def signing_key():
    key = os.getenv("JWT_SECRET")
    if key:
        if len(key.encode()) < 32:
            raise RuntimeError("JWT_SECRET must contain at least 32 bytes")
        return key
    if COOKIE_SECURE:
        raise RuntimeError("JWT_SECRET is required for HTTPS deployments")
    path = ROOT / ".model" / "local-signing-key"
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        with path.with_suffix(".lock").open("a+b") as lock:
            lock.seek(0)
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
            else:
                import fcntl
                fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
            if not path.exists():
                with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as temp:
                    temp.write(secrets.token_hex(48))
                try:
                    os.replace(temp.name, path)
                finally:
                    if os.path.exists(temp.name):
                        os.unlink(temp.name)
    key = path.read_text().strip()
    if len(key.encode()) < 32:
        raise RuntimeError("The local signing key is invalid. Set a strong JWT_SECRET.")
    return key

SECRET = signing_key()

def db_session():
    with Session() as db:
        yield db

def verify_password(value, encoded):
    try:
        return hasher.verify(encoded, value)
    except VerificationError:
        return False

def rate(request, action, limit, seconds=60):
    now = time.monotonic()
    client = request.client.host if request.client else "local"
    with rate_lock:
        if len(buckets) >= 4096:
            for key in list(buckets):
                if not buckets[key] or buckets[key][-1] <= now - 900:
                    del buckets[key]
            if len(buckets) >= 4096 and (client, action) not in buckets:
                raise HTTPException(429, "Rate limit reached. Try again shortly.")
        hits = buckets[(client, action)]
        while hits and hits[0] <= now - seconds:
            hits.popleft()
        if len(hits) >= limit:
            raise HTTPException(429, "Rate limit reached. Try again shortly.", headers={"Retry-After": str(seconds)})
        hits.append(now)

def register(db, name, email, password, demo=False):
    user = User(name=name, email=email, password=hasher.hash(password), demo=demo)
    db.add(user)
    db.flush()
    db.add_all([Settings(user_id=user.id), Account(user_id=user.id, currency="INR")])
    return user

def smtp_settings():
    host = os.getenv("SMTP_HOST", "").strip()
    sender = os.getenv("SMTP_FROM", "").strip()
    user = os.getenv("SMTP_USER") or None
    password = os.getenv("SMTP_PASSWORD")
    tls = os.getenv("SMTP_STARTTLS", "true").lower()
    if not host or not sender:
        return None
    try:
        port = int(os.getenv("SMTP_PORT", "587"))
        address = Address(addr_spec=sender)
    except (ValueError, MessageError):
        return None
    if not address.username or not address.domain or not 1 <= port <= 65535 or (user and not password):
        return None
    if tls not in {"true", "false"} or (tls == "false" and (not LOCAL_APP or host not in {"127.0.0.1", "::1", "localhost"} or user)):
        return None
    return host, port, address.addr_spec, user, password, tls == "true"

def reset_delivery_configured():
    return smtp_settings() is not None

def start_session(db, user, response):
    expires = int(time.time()) + TTL
    token_id = secrets.token_urlsafe(24)
    db.execute(delete(SessionToken).where(SessionToken.user_id == user.id, SessionToken.expires <= int(time.time())))
    db.add(SessionToken(user_id=user.id, token_id=token_id, expires=expires))
    db.commit()
    token = jwt.encode({"sub": str(user.id), "jti": token_id, "exp": expires, "iss": "finwise"}, SECRET, algorithm="HS256")
    response.set_cookie(COOKIE, token, max_age=TTL, httponly=True, secure=COOKIE_SECURE, samesite="lax", path="/")

def lookup_session(request, db):
    token = request.cookies.get(COOKIE, "")
    try:
        claims = jwt.decode(token, SECRET, algorithms=["HS256"], issuer="finwise", options={"require": ["exp", "sub", "jti"]})
        session = db.scalar(select(SessionToken).where(SessionToken.token_id == claims["jti"], SessionToken.user_id == int(claims["sub"])))
        if session and session.expires > int(time.time()):
            return session
    except (jwt.InvalidTokenError, ValueError):
        pass
    return None

def active_session(request: Request, db=Depends(db_session)):
    session = lookup_session(request, db)
    if session is None:
        raise HTTPException(401, "Sign in to continue.")
    return session

def current_user(session=Depends(active_session), db=Depends(db_session)):
    user = db.get(User, session.user_id)
    if user is None:
        raise HTTPException(401, "Sign in to continue.")
    return user

def profile(db, user):
    settings = db.scalar(select(Settings).where(Settings.user_id == user.id))
    return {"id": user.id, "name": user.name, "email": user.email, "demo": user.demo, "currency": settings.currency, "theme": settings.theme, "can_retrain": is_admin(user), "ledger_timezone": APP_ZONE.key}

def is_admin(user):
    return bool(user.admin and not user.demo)

def reset_digest(token):
    return hashlib.sha256(token.encode()).hexdigest()

def send_reset(user_email, token):
    settings = smtp_settings()
    if settings is None:
        return
    host, port, sender, user, password, tls = settings
    message = EmailMessage()
    message["From"], message["To"], message["Subject"] = sender, user_email, "Reset your FinWise AI password"
    message.set_content(f"Use this single-use link within 30 minutes:\n{APP_URL}/reset#token={token}\n\nIf you did not request this, you can ignore this email.")
    with smtplib.SMTP(host, port, timeout=10) as smtp:
        if tls:
            smtp.starttls(context=ssl.create_default_context())
        if user:
            smtp.login(user, password)
        smtp.send_message(message, from_addr=sender, to_addrs=[user_email])

