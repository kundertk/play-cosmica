"""Fan out server events to WebSocket connections. publish() may be called from any thread."""
import asyncio
import logging
import threading

log = logging.getLogger('cosmica.events')


class Subscriber:
    def __init__(self, account_id, is_admin):
        self.account_id = account_id
        self.is_admin = is_admin
        self.queue = asyncio.Queue(maxsize=200)


class EventHub:
    def __init__(self):
        self._loop = None
        self._subs = set()
        self._lock = threading.Lock()

    def bind(self, loop):
        self._loop = loop

    def subscribe(self, account_id, is_admin):
        sub = Subscriber(account_id, is_admin)
        with self._lock:
            self._subs.add(sub)
        return sub

    def unsubscribe(self, sub):
        with self._lock:
            self._subs.discard(sub)

    def publish(self, event, audience):
        """Send `event` (a dict) to the accounts in `audience` (ids) and to every admin."""
        loop = self._loop
        if loop is None:
            return
        with self._lock:
            targets = [s for s in self._subs if s.is_admin or s.account_id in audience]
        for sub in targets:
            try:
                loop.call_soon_threadsafe(self._put, sub, event)
            except RuntimeError:           # the loop is closed (shutting down)
                return

    @staticmethod
    def _put(sub, event):
        try:
            sub.queue.put_nowait(event)
        except asyncio.QueueFull:
            log.warning('a slow WebSocket client missed an event')
