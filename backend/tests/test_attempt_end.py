import pytest

from app.services.attempt_end import (
    EARLY_DEATH, EARLY_DEATH_SECONDS, FAILURE, NO_DATA, AttemptEnd, AttemptFacts, end_of_attempt,
)
from app.services.engine_client import EngineRefusedError, EngineUnavailableError
from app.services.stream_relay import EngineStreamError

LONG = EARLY_DEATH_SECONDS + 1.0
SHORT = EARLY_DEATH_SECONDS - 1.0


@pytest.mark.parametrize('error, first_byte, played, outcome, reason, set_aside', [
    # With video, dead early: early_death whatever the error was.
    (TimeoutError(), True, SHORT, 'early_death', 'read_timeout', EARLY_DEATH),
    (StopAsyncIteration(), True, SHORT, 'early_death', 'upstream_eof', EARLY_DEATH),
    (EngineStreamError('x'), True, 0.0, 'early_death', 'upstream_error', EARLY_DEATH),
    (EngineRefusedError('x'), True, SHORT, 'early_death', 'engine_refused', EARLY_DEATH),
    (EngineUnavailableError('x'), True, SHORT, 'early_death', 'engine_unavailable', EARLY_DEATH),
    # Exactly the limit is no longer early.
    (StopAsyncIteration(), True, EARLY_DEATH_SECONDS, 'ended', 'upstream_eof', FAILURE),
    # With video, after the first minute.
    (TimeoutError(), True, LONG, 'stall', 'read_timeout', FAILURE),
    (StopAsyncIteration(), True, LONG, 'ended', 'upstream_eof', FAILURE),
    (EngineStreamError('x'), True, LONG, 'ended', 'upstream_error', FAILURE),
    (EngineRefusedError('x'), True, LONG, 'ended', 'engine_refused', FAILURE),
    (EngineUnavailableError('x'), True, LONG, 'ended', 'engine_unavailable', FAILURE),
    # No byte at all.
    (TimeoutError(), False, 0.0, 'no_data', 'read_timeout', NO_DATA),
    (StopAsyncIteration(), False, 0.0, 'empty_session', 'upstream_eof', FAILURE),
    (EngineRefusedError('x'), False, 0.0, 'engine_refused', 'engine_refused', FAILURE),
    (EngineUnavailableError('x'), False, 0.0, 'engine_unavailable', 'engine_unavailable', FAILURE),
    (EngineStreamError('x'), False, 0.0, 'upstream_error', 'upstream_error', FAILURE),
])
def test_end_of_attempt_table(error, first_byte, played, outcome, reason, set_aside):
    assert end_of_attempt(AttemptFacts(error, first_byte, played)) == AttemptEnd(outcome, reason, set_aside)
