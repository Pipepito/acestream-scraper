import pytest

from app.services.set_aside_sources import (
    EARLY_DEATH, FAILURE, FAILURE_COOLDOWN_SECONDS, MAX_REMEMBERED, NO_DATA, SET_ASIDE_SECONDS, SetAsideSources,
)

A, B, C = 'a' * 40, 'b' * 40, 'c' * 40


@pytest.fixture
def clock():
    return [1000.0]


@pytest.fixture
def memory(clock):
    return SetAsideSources(clock=lambda: clock[0])


def test_the_lengths_per_reason():
    assert SET_ASIDE_SECONDS == {FAILURE: 60.0, NO_DATA: 600.0, EARLY_DEATH: 1800.0}
    assert FAILURE_COOLDOWN_SECONDS == 60.0


def test_nothing_remembered_keeps_the_given_order(memory):
    assert memory.order([C, A, B]) == [C, A, B]
    assert not memory.failed_recently(A)


def test_a_set_aside_source_goes_after_the_others_keeping_their_order(memory):
    memory.record(A, FAILURE)
    assert memory.order([A, B, C]) == [B, C, A]


def test_set_aside_sources_go_by_when_they_come_back(memory, clock):
    memory.record(A, EARLY_DEATH)
    clock[0] += 10
    memory.record(B, FAILURE)
    clock[0] += 10
    memory.record(C, NO_DATA)
    assert memory.order([A, B, C]) == [B, C, A]


@pytest.mark.parametrize('reason', [FAILURE, NO_DATA, EARLY_DEATH])
def test_each_reason_lasts_its_own_length(memory, clock, reason):
    memory.record(A, reason)
    clock[0] += SET_ASIDE_SECONDS[reason] - 0.5
    assert memory.order([A, B]) == [B, A]
    clock[0] += 0.5
    assert memory.order([A, B]) == [A, B]


@pytest.mark.parametrize('reason', [FAILURE, NO_DATA, EARLY_DEATH])
def test_recent_is_the_first_60_seconds_whatever_the_reason(memory, clock, reason):
    memory.record(A, reason)
    assert memory.failed_recently(A)
    clock[0] += FAILURE_COOLDOWN_SECONDS - 0.5
    assert memory.failed_recently(A)
    clock[0] += 0.5
    assert not memory.failed_recently(A)
    # Still behind the others for as long as its reason says.
    assert memory.order([A, B]) == ([A, B] if reason == FAILURE else [B, A])


def test_a_later_record_replaces_an_earlier_one(memory, clock):
    memory.record(A, EARLY_DEATH)
    clock[0] += 5
    memory.record(A, FAILURE)
    clock[0] += SET_ASIDE_SECONDS[FAILURE]
    assert memory.order([A, B]) == [A, B]
    assert not memory.failed_recently(A)


def test_a_forgotten_entry_is_gone_for_failed_recently_too(memory, clock):
    memory.record(A, FAILURE)
    clock[0] += SET_ASIDE_SECONDS[FAILURE]
    assert not memory.failed_recently(A)
    assert memory.order([A, B]) == [A, B]


def test_clear_forgets_everything(memory):
    memory.record(A, EARLY_DEATH)
    memory.clear()
    assert memory.order([A, B]) == [A, B]
    assert not memory.failed_recently(A)


def test_the_memory_is_bounded_and_forgets_the_oldest_first(memory):
    for number in range(MAX_REMEMBERED + 1):
        memory.record(f'{number:040d}', EARLY_DEATH)
    oldest, newest = f'{0:040d}', f'{MAX_REMEMBERED:040d}'
    assert len(memory._entries) == MAX_REMEMBERED
    assert not memory.failed_recently(oldest)
    assert memory.failed_recently(newest)
    assert memory.order([newest, oldest]) == [oldest, newest]
