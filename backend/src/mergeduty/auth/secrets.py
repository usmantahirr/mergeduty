"""Secrets for phase 1 accounts: argon2id password hashes, link and session tokens (stored only as SHA-256), TOTP
(RFC 6238, 30 s, 6 digits; about 20 lines, so no dependency) and recovery codes."""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import struct
from functools import lru_cache
from pathlib import Path

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

_ph = PasswordHasher()  # argon2id with the library's current defaults


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(stored: str | None, password: str) -> bool:
    if not stored:
        _ph.hash(password)  # spend the same time when there is no account, so timing doesn't tell
        return False
    try:
        return _ph.verify(stored, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def new_token() -> str:
    """A URL-safe random token for invite, reset, setup and session links (256 bits)."""
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    """Tokens are stored only as their SHA-256, so a copy of the state file can't be used to sign in."""
    return hashlib.sha256(token.encode()).hexdigest()


# ------------------------------------------------------------------ TOTP (RFC 6238)

def new_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def totp(secret: str, at: float, step: int = 30, digits: int = 6) -> str:
    key = base64.b32decode(secret.upper() + "=" * (-len(secret) % 8))
    counter = struct.pack(">Q", int(at // step))
    digest = hmac.new(key, counter, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code = (struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF) % 10**digits
    return str(code).zfill(digits)


def verify_totp(secret: str, code: str, at: float, window: int = 1) -> bool:
    """Accept the current 30-second code and one step either side (clock drift)."""
    code = code.strip().replace(" ", "")
    return any(hmac.compare_digest(totp(secret, at + i * 30), code) for i in range(-window, window + 1))


def otpauth_uri(secret: str, email: str, issuer: str = "MergeDuty") -> str:
    from urllib.parse import quote

    return f"otpauth://totp/{quote(issuer)}:{quote(email)}?secret={secret}&issuer={quote(issuer)}&digits=6&period=30"


def new_recovery_codes(n: int = 8) -> list[str]:
    """Eight one-time codes like "4f7k-2m9q"; stored hashed, shown once."""
    alphabet = "23456789abcdefghjkmnpqrstuvwxyz"
    return ["-".join("".join(secrets.choice(alphabet) for _ in range(4)) for _ in range(2)) for _ in range(n)]


# ------------------------------------------------------------------ common passwords

@lru_cache(maxsize=1)
def common_passwords(path: str = "") -> frozenset[str]:
    """The built-in list (common_passwords.txt), or a bigger one from `MERGEDUTY_COMMON_PASSWORDS_FILE`."""
    p = Path(path) if path else Path(__file__).with_name("common_passwords.txt")
    words = (line.strip().lower() for line in p.read_text(encoding="utf-8").splitlines())
    return frozenset(w for w in words if w and not w.startswith("#"))
