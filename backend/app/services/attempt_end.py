"""How one relay attempt at a source ended, as a pure function.

`end_of_attempt` turns the facts of an attempt that ended (the exception that
ended it, whether a first byte arrived, how long it played) into three
answers: the outcome for the per-source statistics, the reason for the log,
and how long the relay should keep the source behind the others.

Outcomes: no_data (no byte in time), empty_session (the engine ended it at
once), engine_refused, engine_unavailable, upstream_error, early_death (video,
then dead within EARLY_DEATH_SECONDS), stall (silent for STALL_SECONDS after
that) and ended (the source ended after that). ok (it played until the viewer
left) and handover (it played until a newer GET of the channel took over) are
not attempts that ended in failure, so they are not decided here.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

from app.services.engine_client import EngineRefusedError, EngineUnavailableError

# Video that dies within its first minute is most likely an old broadcast the
# engine still holds pieces of: the source failed to start, and stays behind
# the others for longer.
EARLY_DEATH_SECONDS = 60.0

# Why a source is set aside (what the relay's failure memory records).
FAILURE = 'failure'
NO_DATA = 'no_data'
EARLY_DEATH = 'early_death'


@dataclass(frozen=True)
class AttemptFacts:
    error: Optional[BaseException]
    first_byte: bool
    played: float


@dataclass(frozen=True)
class AttemptEnd:
    outcome: Optional[str]
    reason: Optional[str]
    set_aside: Optional[str]


def end_of_attempt(facts: AttemptFacts) -> AttemptEnd:
    exc = facts.error
    timed_out = isinstance(exc, TimeoutError)
    early_death = facts.first_byte and facts.played < EARLY_DEATH_SECONDS
    set_aside = (
        EARLY_DEATH if early_death else
        NO_DATA if not facts.first_byte and timed_out else
        FAILURE
    )
    outcome = (
        'early_death' if early_death else
        'stall' if facts.first_byte and timed_out else
        'ended' if facts.first_byte else
        'no_data' if timed_out else
        'empty_session' if isinstance(exc, StopAsyncIteration) else
        'engine_refused' if isinstance(exc, EngineRefusedError) else
        'engine_unavailable' if isinstance(exc, EngineUnavailableError) else
        'upstream_error'
    )
    # Not the upstream exception text: it can contain URLs with credentials.
    # EOF is kept distinct from our read deadline.
    reason = (
        'read_timeout' if timed_out else
        'upstream_eof' if isinstance(exc, StopAsyncIteration) else
        'engine_refused' if isinstance(exc, EngineRefusedError) else
        'engine_unavailable' if isinstance(exc, EngineUnavailableError) else
        'upstream_error'
    )
    return AttemptEnd(outcome=outcome, reason=reason, set_aside=set_aside)
