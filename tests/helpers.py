"""Helpers that smooth over Python 2 and 3 differences in tests."""
from __future__ import print_function, division


def to_text(value):
    """Return value as a native text string (decodes bytes on Python 3)."""
    if isinstance(value, bytes) and not isinstance(value, str):
        return value.decode('utf-8')
    return value
