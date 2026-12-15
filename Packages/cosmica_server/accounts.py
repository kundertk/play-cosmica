"""Accounts, sessions, registration and the first-start setup code."""
import logging
import os
import re
from datetime import timedelta

from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError

from . import security
from .errors import ApiError, bad_request, conflict, forbidden, not_found
from .models import Account, Game, GameCode, SetupCode, UserSession, utcnow

log = logging.getLogger('cosmica.accounts')

EMAIL_RE = re.compile(r'^[^@\s]{1,64}@[^@\s]+\.[^@\s]+$')
NICKNAME_RE = re.compile(r'^[\w][\w \-]{1,22}[\w]$')
LAST_SEEN_STEP = timedelta(minutes=1)


def clean_email(email):
    email = (email or '').strip().lower()
    if len(email) > 254 or not EMAIL_RE.match(email):
        raise bad_request('invalid_email', 'That does not look like an email address.')
    return email


def clean_nickname(nickname):
    nickname = re.sub(r'\s+', ' ', (nickname or '').strip())
    if not NICKNAME_RE.match(nickname):
        raise bad_request('invalid_nickname', 'A nickname has 3 to 24 letters, digits, spaces, _ or -.')
    return nickname


class AccountService:
    def __init__(self, settings, session_factory, limiter, games):
        self.settings = settings
        self.db = session_factory
        self.limiter = limiter
        self.games = games           # GameService: joins the game a code belongs to

    # ---- first start --------------------------------------------------------------------------------------------
    @property
    def setup_code_path(self):
        return self.settings.data_dir / 'setup-code.txt'

    def ensure_setup_code(self):
        """With no admin yet, make sure one unused setup code exists; print it to the log and keep it in the data folder."""
        with self.db() as s:
            if s.scalar(select(func.count()).select_from(Account).where(Account.is_admin.is_(True))):
                return None
            pending = s.scalar(select(SetupCode).where(SetupCode.used_at.is_(None)))
            code = None
            if pending is not None and self.setup_code_path.exists():
                code = self.setup_code_path.read_text().strip()
                if security.code_hash(code) != pending.code_hash:
                    code = None
            if code is None:
                if pending is not None:
                    s.delete(pending)
                code = security.new_setup_code()
                s.add(SetupCode(code_hash=security.code_hash(code)))
                s.commit()
                self._write_setup_code(code)
        log.warning('FIRST START: no admin account yet. Register with this one-time setup code to become the admin: %s '
                    '(also saved in %s)', code, self.setup_code_path)
        return code

    def _write_setup_code(self, code):
        path = self.setup_code_path
        path.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, 'w') as f:
            f.write(code + '\n')

    def needs_setup(self):
        with self.db() as s:
            return not s.scalar(select(func.count()).select_from(Account).where(Account.is_admin.is_(True)))

    # ---- registration and login ---------------------------------------------------------------------------------
    def register(self, email, nickname, password, code, ip, user_agent=''):
        """Create an account. Returns (account, session token, game joined or None)."""
        lim = self.settings.limits
        self.limiter.check('register:' + ip, lim.register_per_ip)
        self.limiter.check('code:' + ip, lim.code_failures_per_ip)
        self.limiter.hit('register:' + ip, lim.register_per_ip)
        email = clean_email(email)
        nickname = clean_nickname(nickname)
        security.check_password_rules(password)
        norm = security.normalize_code(code) if code else ''
        if code and not norm:
            self.limiter.hit('code:' + ip, lim.code_failures_per_ip)
            raise bad_request('invalid_code', 'That code is not valid.')
        with self.db() as s:
            setup = None
            game = None
            if norm:
                digest = security.code_hash(norm)
                for row in s.scalars(select(SetupCode).where(SetupCode.used_at.is_(None))):
                    if security.same_hash(row.code_hash, digest):
                        setup = row
                if setup is None:
                    if self.settings.registration == 'closed':
                        raise forbidden('registration_closed', 'Registration is closed. Ask an admin for an account.')
                    game = self.games.game_for_code(s, norm)
                    if game is None:
                        self.limiter.hit('code:' + ip, lim.code_failures_per_ip)
                        raise bad_request('invalid_code', 'That code is not valid, or the game is full or has started.')
            elif self.settings.registration == 'closed':
                raise forbidden('registration_closed', 'Registration is closed. Ask an admin for an account.')
            elif self.settings.registration == 'invite':
                raise bad_request('code_required', 'You need a game code to register.')
            account = Account(email=email, nickname=nickname, nickname_key=nickname.lower(),
                              password_hash=security.hash_password(password), is_admin=setup is not None)
            s.add(account)
            try:
                s.flush()
            except IntegrityError:
                s.rollback()
                raise self._duplicate(email, nickname)
            if setup is not None:
                # claim the code atomically, so two registrations cannot both use it
                claimed = s.execute(update(SetupCode).where(SetupCode.id == setup.id, SetupCode.used_at.is_(None))
                                    .values(used_at=utcnow()))
                if claimed.rowcount != 1:
                    s.rollback()
                    raise bad_request('invalid_code', 'That code is not valid.')
            if game is not None:
                self.games.add_member(s, game, account)
            token = self._new_session(s, account, user_agent)
            s.commit()
            joined = game
        if game is not None:
            self.games.announce_players(game, 'player.joined')
        if setup is not None:
            try:
                self.setup_code_path.unlink()
            except FileNotFoundError:
                pass
            log.info('The first admin account was created; the setup code is used up.')
        return account, token, joined

    def _duplicate(self, email, nickname):
        with self.db() as s:
            if s.scalar(select(Account.id).where(Account.email == email)):
                return conflict('email_taken', 'An account with that email address exists.')
        return conflict('nickname_taken', 'That nickname is taken.')

    def create_account(self, email, nickname, password, is_admin=False):
        """Admin path: make an account with no code."""
        email = clean_email(email)
        nickname = clean_nickname(nickname)
        security.check_password_rules(password)
        with self.db() as s:
            account = Account(email=email, nickname=nickname, nickname_key=nickname.lower(),
                              password_hash=security.hash_password(password), is_admin=is_admin)
            s.add(account)
            try:
                s.commit()
            except IntegrityError:
                s.rollback()
                raise self._duplicate(email, nickname)
            return account

    def login(self, email, password, ip, user_agent=''):
        lim = self.settings.limits
        email = (email or '').strip().lower()
        self.limiter.check('login-ip:' + ip, lim.login_per_ip)
        self.limiter.check('login-email:' + email, lim.login_per_email)
        with self.db() as s:
            account = s.scalar(select(Account).where(Account.email == email))
            ok = security.verify_password(account.password_hash if account else None, password or '')
            if not ok:
                self.limiter.hit('login-ip:' + ip, lim.login_per_ip)
                self.limiter.hit('login-email:' + email, lim.login_per_email)
                raise ApiError(401, 'invalid_credentials', 'Wrong email or password.')
            if account.disabled:
                raise forbidden('account_disabled', 'This account is disabled.')
            self.limiter.reset('login-email:' + email)
            token = self._new_session(s, account, user_agent)
            s.commit()
            return account, token

    # ---- sessions -----------------------------------------------------------------------------------------------
    def _new_session(self, s, account, user_agent):
        token = security.new_token()
        now = utcnow()
        s.add(UserSession(id=security.token_hash(token), account_id=account.id, created_at=now, last_seen=now,
                          expires_at=now + timedelta(days=self.settings.session_days), user_agent=(user_agent or '')[:200]))
        s.execute(delete(UserSession).where(UserSession.expires_at < now))      # tidy up old ones
        return token

    def account_for_token(self, token):
        """The account for a cookie token, or None. Every use pushes the expiry 30 days on (written once a minute)."""
        if not token:
            return None
        with self.db() as s:
            row = s.get(UserSession, security.token_hash(token))
            if row is None:
                return None
            now = utcnow()
            if row.expires_at <= now:
                s.delete(row)
                s.commit()
                return None
            account = s.get(Account, row.account_id)
            if account is None or account.disabled:
                return None
            if now - row.last_seen > LAST_SEEN_STEP:
                row.last_seen = now
                row.expires_at = now + timedelta(days=self.settings.session_days)
                s.commit()
            s.expunge(account)
            return account

    def logout(self, token):
        with self.db() as s:
            s.execute(delete(UserSession).where(UserSession.id == security.token_hash(token or '')))
            s.commit()

    # ---- account changes ----------------------------------------------------------------------------------------
    def change_nickname(self, account_id, nickname):
        nickname = clean_nickname(nickname)
        with self.db() as s:
            account = s.get(Account, account_id)
            account.nickname = nickname
            account.nickname_key = nickname.lower()
            try:
                s.commit()
            except IntegrityError:
                s.rollback()
                raise conflict('nickname_taken', 'That nickname is taken.')
            return account

    def change_password(self, account_id, current, new, user_agent=''):
        """New password; every session of the account ends, and the caller gets a fresh one."""
        security.check_password_rules(new)
        with self.db() as s:
            account = s.get(Account, account_id)
            if not security.verify_password(account.password_hash, current or ''):
                raise ApiError(401, 'invalid_credentials', 'The current password is wrong.')
            account.password_hash = security.hash_password(new)
            s.execute(delete(UserSession).where(UserSession.account_id == account_id))
            token = self._new_session(s, account, user_agent)
            s.commit()
            return token

    # ---- admin --------------------------------------------------------------------------------------------------
    def list_accounts(self):
        with self.db() as s:
            return list(s.scalars(select(Account).order_by(Account.created_at)))

    def admin_update(self, account_id, acting_id, *, disabled=None, is_admin=None, new_password=None):
        with self.db() as s:
            account = s.get(Account, account_id)
            if account is None:
                raise not_found('No such account.')
            if account_id == acting_id and (disabled or is_admin is False):
                raise bad_request('self_lockout', 'You cannot disable or demote yourself.')
            if disabled is not None:
                account.disabled = disabled
            if is_admin is not None:
                account.is_admin = is_admin
            if new_password is not None:
                security.check_password_rules(new_password)
                account.password_hash = security.hash_password(new_password)
            if disabled or new_password is not None:
                s.execute(delete(UserSession).where(UserSession.account_id == account_id))
            s.commit()
            return account
