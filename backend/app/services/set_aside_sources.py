"""Which sources the relay keeps behind the others, for how long and why.

A short, bounded, process-local memory of sources the relay saw fail, so that
a reconnect does not pick a known failure ahead of healthy alternatives. Each
source is set aside for a reason, and the reason says for how long:

- FAILURE (60 s): the plain case, e.g. an engine session that ended at once
  (often the previous viewing's session still closing, not the source).
- NO_DATA (10 min): no byte in the whole start time; not as long as an early
  death, because a broadcast may start later.
- EARLY_DEATH (30 min): video that dies within its first minute is most likely
  an old broadcast the engine still holds pieces of.

It does not overwrite verified DB probe results: verdicts that a source is
healthy (or dead) for days live elsewhere. A later record of a source replaces
an earlier one, whatever their lengths.
"""
from __future__ import annotations

from collections import OrderedDict
import threading
import time
from typing import Callable, Iterable

FAILURE = 'failure'
NO_DATA = 'no_data'
EARLY_DEATH = 'early_death'

SET_ASIDE_SECONDS = {FAILURE: 60.0, NO_DATA: 600.0, EARLY_DEATH: 1800.0}
# What counts as "recent" for failed_recently, whatever the reason.
FAILURE_COOLDOWN_SECONDS = 60.0
MAX_REMEMBERED = 4096


class SetAsideSources:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._lock = threading.Lock()
        # source id -> (when it failed, until when it stays behind the others)
        self._entries: OrderedDict[str, tuple[float, float]] = OrderedDict()

    def record(self, source_id: str, reason: str) -> None:
        with self._lock:
            now = self._clock()
            self._entries[source_id] = (now, now + SET_ASIDE_SECONDS[reason])
            self._entries.move_to_end(source_id)
            while len(self._entries) > MAX_REMEMBERED:
                self._entries.popitem(last=False)

    def order(self, source_ids: Iterable[str]) -> list[str]:
        """The sources not set aside first, the set-aside ones after them,
        those that come back soonest first; the given order otherwise."""
        with self._lock:
            self._forget_over()
            return sorted(source_ids, key=lambda sid: (sid in self._entries,
                                                       self._entries[sid][1] if sid in self._entries else 0))

    def failed_recently(self, source_id: str) -> bool:
        """Whether the relay saw this source fail in the last
        FAILURE_COOLDOWN_SECONDS, measured from the failure itself: a longer
        reason keeps the source behind the others in `order`, not "recent"
        here for longer."""
        with self._lock:
            self._forget_over()
            entry = self._entries.get(source_id)
            return entry is not None and self._clock() - entry[0] < FAILURE_COOLDOWN_SECONDS

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()

    def _forget_over(self) -> None:
        now = self._clock()
        for sid, (_failed_at, until) in list(self._entries.items()):
            if now >= until:
                del self._entries[sid]


set_aside_sources = SetAsideSources()
