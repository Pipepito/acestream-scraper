"""Shared publication rules for stable TV links and the HDHomeRun lineup."""
from app.models.models import AcestreamChannel
from app.services.source_health import published_when_only_online
from app.services.stream_history import unusable_ids
from app.services.stream_ranking import sort_streams_curated
from app.utils.stream_kind import is_acestream_id, is_http_id


def supported_tuner_stream(stream: AcestreamChannel) -> bool:
    """Accept stored media identities, never arbitrary URLs supplied by clients."""
    return bool(is_acestream_id(stream.id) or (is_http_id(stream.id) and stream.stream_url))


def exportable(stream):
    # Catalogue HTTP inputs can contain signed URLs and private headers.
    return not (stream.stream_url and (stream.source_url or '').startswith('catalogue:'))


def published_channels(db, channels, *, only_online, hide_unusable, source_ids=None):
    """Yield each eligible TV channel and all its ranked fallback sources."""
    gone = unusable_ids(db, [s for tv in channels for s in tv.acestream_channels]) if hide_unusable else set()
    for tv in channels:
        streams = [s for s in tv.acestream_channels
                   if s.is_active and supported_tuner_stream(s) and exportable(s)
                   and s.id.lower() not in gone and (source_ids is None or s.id in source_ids)]
        if streams and (not only_online or any(map(published_when_only_online, streams))):
            yield tv, sort_streams_curated(streams)
