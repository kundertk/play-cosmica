"""Passwords, tokens, codes and rate limits."""
import hashlib
import hmac
import re
import secrets
import threading
import time
from collections import defaultdict, deque

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from .errors import ApiError

_hasher = PasswordHasher()           # argon2id with the library's current default costs
MIN_PASSWORD = 10
MAX_PASSWORD = 256
_DUMMY_HASH = _hasher.hash('dummy password for equal timing')


def hash_password(password):
    return _hasher.hash(password)


def verify_password(stored_hash, password):
    """True when the password matches. With no stored hash, still does the work so timing does not tell."""
    if stored_hash is None:
        try:
            _hasher.verify(_DUMMY_HASH, password)
        except VerificationError:
            pass
        return False
    try:
        return _hasher.verify(stored_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def check_password_rules(password):
    if len(password) < MIN_PASSWORD:
        raise ApiError(400, 'password_too_short', 'The password needs at least %d characters.' % MIN_PASSWORD)
    if len(password) > MAX_PASSWORD:
        raise ApiError(400, 'password_too_long', 'The password is too long.')


def new_token():
    return secrets.token_urlsafe(32)


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'      # no 0, O, 1, I


def new_game_code():
    s = ''.join(secrets.choice(CODE_ALPHABET) for _ in range(8))
    return s[:4] + '-' + s[4:]


def new_setup_code():
    s = ''.join(secrets.choice(CODE_ALPHABET) for _ in range(16))
    return '-'.join(s[i:i + 4] for i in range(0, 16, 4))


def normalize_code(text):
    """Capitals, no spaces; accepts a code typed without its dashes. Returns '' for rubbish."""
    s = re.sub(r'[\s-]', '', text or '').upper()
    if not re.fullmatch('[A-Z0-9]{8}|[A-Z0-9]{16}', s):
        return ''
    return '-'.join(s[i:i + 4] for i in range(0, len(s), 4))


def code_hash(code):
    return hashlib.sha256(code.encode()).hexdigest()


def same_hash(a, b):
    return hmac.compare_digest(a, b)


class RateLimiter:
    """Counts events per key in a sliding window. In memory, so it resets on restart (one process)."""

    def __init__(self, clock=time.monotonic):
        self._events = defaultdict(deque)
        self._lock = threading.Lock()
        self._clock = clock

    def _prune(self, key, window):
        q = self._events[key]
        cutoff = self._clock() - window
        while q and q[0] <= cutoff:
            q.popleft()
        return q

    def check(self, key, limit):
        """Raise 429 when `key` already used up `limit` = (attempts, window seconds)."""
        attempts, window = limit
        with self._lock:
            if len(self._prune(key, window)) >= attempts:
                raise ApiError(429, 'rate_limited', 'Too many attempts. Try again later.')

    def hit(self, key, limit):
        with self._lock:
            self._prune(key, limit[1]).append(self._clock())

    def reset(self, key):
        with self._lock:
            self._events.pop(key, None)
