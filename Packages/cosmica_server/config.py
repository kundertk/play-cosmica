"""Server settings, read from the environment (COSMICA_*)."""
import os
import shlex
from dataclasses import dataclass, field
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
REGISTRATION_MODES = ('invite', 'open', 'closed')


class ConfigError(Exception):
    pass


def default_engine():
    return ['node', str(REPO_ROOT / 'engine-cli' / 'dist' / 'cli.bundle.mjs')]


def _flag(env, name):
    return env.get(name, '0').strip().lower() in ('1', 'true', 'yes', 'on')


@dataclass(frozen=True)
class Limits:
    """Rate limits: (attempts, window in seconds)."""
    login_per_ip: tuple = (30, 900)
    login_per_email: tuple = (8, 900)
    register_per_ip: tuple = (10, 3600)
    code_failures_per_ip: tuple = (10, 900)


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    dev: bool = False
    insecure_cookies: bool = False        # development only: the cookie lacks the Secure flag (plain HTTP)
    registration: str = 'invite'
    round_check_seconds: int = 60
    warn_minutes: int = 60                # the round.deadline event is sent this long before a deadline
    session_days: int = 30
    trust_proxy: bool = False             # take the client address from X-Forwarded-For (behind a reverse proxy)
    engine_command: tuple = field(default_factory=lambda: tuple(default_engine()))
    web_dir: Path = REPO_ROOT / 'web' / 'dist'
    game_data_dir: Path = REPO_ROOT / 'Data'        # maps and CSV rules data
    limits: Limits = Limits()

    def __post_init__(self):
        if self.registration not in REGISTRATION_MODES:
            raise ConfigError('COSMICA_REGISTRATION must be one of %s' % ', '.join(REGISTRATION_MODES))
        if self.insecure_cookies and not self.dev:
            raise ConfigError('COSMICA_INSECURE_COOKIES needs COSMICA_DEV=1 (it drops the Secure flag from the session cookie)')

    @property
    def db_path(self):
        return Path(self.data_dir) / 'accounts.sqlite3'

    @property
    def secure_cookies(self):
        return not self.insecure_cookies

    @classmethod
    def from_env(cls, env=None):
        env = os.environ if env is None else env
        kwargs = {}
        if env.get('COSMICA_ENGINE'):
            kwargs['engine_command'] = tuple(shlex.split(env['COSMICA_ENGINE']))
        if env.get('COSMICA_WEB_DIR'):
            kwargs['web_dir'] = Path(env['COSMICA_WEB_DIR'])
        dev = _flag(env, 'COSMICA_DEV')
        return cls(
            data_dir=Path(env.get('COSMICA_DATA_DIR', str(REPO_ROOT / 'server-data'))),
            dev=dev,
            insecure_cookies=_flag(env, 'COSMICA_INSECURE_COOKIES'),
            registration=env.get('COSMICA_REGISTRATION', 'invite'),
            round_check_seconds=int(env.get('COSMICA_ROUND_CHECK_SECONDS', '60')),
            trust_proxy=_flag(env, 'COSMICA_TRUST_PROXY'),
            **kwargs,
        )
