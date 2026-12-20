"""
API endpoints for playlist management and generation
"""
from fastapi import APIRouter, Depends, Query, HTTPException, Request
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session
from typing import List, Optional

from app.config.database import get_db
from app.api.auth import authenticated_player_url
from app.repositories.settings_repository import SettingsRepository
from app.services.playlist_service import PlaylistService
from app.schemas.channel import PlaylistGuideCoverage
from app.services.public_url_service import resolve_public_base_url
from app.services.task_service import task_service

router = APIRouter()

M3U_DOWNLOAD_HEADERS = {"Content-Disposition": "attachment; filename=playlist.m3u", "Cache-Control": "private, no-store"}

#: Canonical XMLTV route; the m3u points players at it through url-tvg.
EPG_XML_PATH = "/api/v1/epg/xml"


def split_groups(values: Optional[List[str]], known: set) -> Optional[List[str]]:
    """Repeated ``include_groups=`` parameters are canonical. A value is split on
    commas only when it is not itself a known group name, so hand-typed comma
    lists keep working without breaking group names that contain commas."""
    if not values:
        return None
    groups: List[str] = []
    for value in values:
        parts = [value] if value in known else [part.strip() for part in value.split(",")]
        groups.extend(part for part in parts if part)
    return groups or None


def epg_url_for(request: Request, db: Session) -> str:
    """Where a player should fetch the guide, for the playlist's url-tvg.

    Resolved like every other externally visible URL in the app (spec 4.3, the
    same helper the tuner uses), so it honours the configured public base URL
    and a reverse proxy's forwarded headers rather than whatever host the app
    happens to be bound to.
    """
    public = resolve_public_base_url(request, SettingsRepository(db)).url
    return authenticated_player_url(request, f"{public}{EPG_XML_PATH}")


def playlist_service_for(request: Request, db: Session) -> PlaylistService:
    """A playlist service that knows the public address, which a
    broadcaster's live channel links to (/live/...)."""
    public = resolve_public_base_url(request, SettingsRepository(db)).url
    return PlaylistService(db, live_base_url=public)


def trigger_url_scrape_refresh() -> None:
    """Kick off the URL-scraping background task for playlist refresh=true.

    Matches v1 semantics: the scrape is fire-and-forget and the playlist is
    generated from current data. Skipped when a scrape is already running or
    the scheduler is unavailable (e.g. under tests); never fails the request.
    """
    import logging
    try:
        outcome = task_service.run_task_now("url_scraping")
        logging.getLogger("app.api.playlists").info(
            "playlist refresh requested url_scraping trigger=%s", outcome
        )
    except Exception as exc:
        logging.getLogger("app.api.playlists").warning(
            "playlist refresh trigger failed error=%s", exc
        )


@router.get("/guide-coverage", response_model=PlaylistGuideCoverage)
def guide_coverage(db: Session = Depends(get_db)):
    return PlaylistService(db).guide_coverage()


@router.get("/m3u", response_class=PlainTextResponse)
async def get_m3u_playlist(
    request: Request,
    search: Optional[str] = None,
    group: Optional[str] = None,
    only_online: Optional[bool] = None,
    include_unassigned: Optional[bool] = Query(None, description="Append unassigned streams at the end; defaults off for TV relay formats, on for stream formats."),
    per_source: bool = Query(False, description="TV relay formats: list each source under its channel, to switch by hand."),
    hide_unusable: Optional[bool] = Query(None, description="Override the tuner hide_unusable setting for this request."),
    favorites_only: bool = False,
    include_groups: Optional[List[str]] = Query(None),
    exclude_groups: Optional[List[str]] = Query(None),
    base_url: Optional[str] = Query(None),
    base_url_id: Optional[int] = Query(None),
    format: Optional[str] = Query(None),
    refresh: bool = False,
    db: Session = Depends(get_db)
):
    """
    Generate M3U playlist with specified filters

    - **search**: Optional search term for channel names
    - **group**: Optional specific group to filter by
    - **only_online**: Whether to include only online channels (defaults to tuner settings for stable links, true otherwise)
    - **include_groups**: Groups to include; repeat the parameter per group (a comma list also works)
    - **exclude_groups**: Groups to exclude; repeat the parameter per group (a comma list also works)
    - **refresh**: Trigger a background rescrape of all enabled URLs
    """
    if refresh:
        trigger_url_scrape_refresh()

    playlist_service = playlist_service_for(request, db)

    try:
        known = set(await playlist_service.get_channel_groups()) if include_groups or exclude_groups else set()
        include_groups_list = split_groups(include_groups, known)
        exclude_groups_list = split_groups(exclude_groups, known)

        m3u_content = await playlist_service.generate_playlist(
            search=search,
            group=group,
            only_online=only_online,
            include_unassigned=include_unassigned,
            per_source=per_source,
            hide_unusable=hide_unusable,
            favorites_only=favorites_only,
            include_groups=include_groups_list,
            exclude_groups=exclude_groups_list,
            base_url=base_url,
            base_url_id=base_url_id,
            format=format,
            epg_url=epg_url_for(request, db),
        )

        headers = M3U_DOWNLOAD_HEADERS
        # Return the M3U content with proper headers
        return PlainTextResponse(m3u_content, headers=headers)
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to generate playlist: {str(e)}"
        )


@router.get("/playlists/m3u", response_class=PlainTextResponse)
async def get_m3u_playlist_compat(
    request: Request,
    search: Optional[str] = None,
    group: Optional[str] = None,
    only_online: Optional[bool] = None,
    include_unassigned: Optional[bool] = Query(None, description="Append unassigned streams at the end; defaults off for TV relay formats, on for stream formats."),
    per_source: bool = Query(False, description="TV relay formats: list each source under its channel, to switch by hand."),
    hide_unusable: Optional[bool] = Query(None, description="Override the tuner hide_unusable setting for this request."),
    favorites_only: bool = False,
    include_groups: Optional[List[str]] = Query(None),
    exclude_groups: Optional[List[str]] = Query(None),
    base_url: Optional[str] = Query(None),
    base_url_id: Optional[int] = Query(None),
    format: Optional[str] = Query(None),
    refresh: bool = False,
    db: Session = Depends(get_db)
):
    """
    Compatibility route for M3U playlist generation

    This route exists to support legacy URLs. It behaves identically to the
    /m3u endpoint.
    """
    return await get_m3u_playlist(
        request=request,
        search=search,
        group=group,
        only_online=only_online,
        include_unassigned=include_unassigned,
        per_source=per_source,
        hide_unusable=hide_unusable,
        favorites_only=favorites_only,
        include_groups=include_groups,
        exclude_groups=exclude_groups,
        base_url=base_url,
        base_url_id=base_url_id,
        format=format,
        refresh=refresh,
        db=db
    )


@router.get("/tv-channels/m3u", response_class=PlainTextResponse)
async def get_tv_channels_playlist(
    request: Request,
    search: Optional[str] = None,
    favorites_only: bool = False,
    base_url: Optional[str] = Query(None),
    base_url_id: Optional[int] = Query(None),
    format: Optional[str] = Query(None),
    refresh: bool = False,
    db: Session = Depends(get_db)
):
    """
    Generate a curated M3U playlist of TV channels with their assigned
    acestreams, ordered by channel number then name.

    - **search**: Optional search term for TV channel names
    - **favorites_only**: Only include favorite TV channels
    - **refresh**: Trigger a background rescrape of all enabled URLs
    """
    if refresh:
        trigger_url_scrape_refresh()

    playlist_service = playlist_service_for(request, db)
    try:
        m3u_content = await playlist_service.generate_tv_channels_playlist(
            search=search,
            favorites_only=favorites_only,
            base_url=base_url,
            base_url_id=base_url_id,
            format=format,
            epg_url=epg_url_for(request, db),
        )
        return PlainTextResponse(m3u_content, headers=M3U_DOWNLOAD_HEADERS)
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to generate TV channels playlist: {str(e)}"
        )


@router.get("/all-streams/m3u", response_class=PlainTextResponse)
async def get_all_streams_playlist(
    request: Request,
    search: Optional[str] = None,
    include_unassigned: bool = True,
    base_url: Optional[str] = Query(None),
    base_url_id: Optional[int] = Query(None),
    format: Optional[str] = Query(None),
    refresh: bool = False,
    db: Session = Depends(get_db)
):
    """
    Generate an M3U playlist of numbered TV channels followed by unassigned
    acestreams (numbered from 9000).

    - **search**: Optional search term for channel names
    - **include_unassigned**: Append streams not assigned to any TV channel
    - **refresh**: Trigger a background rescrape of all enabled URLs
    """
    if refresh:
        trigger_url_scrape_refresh()

    playlist_service = playlist_service_for(request, db)
    try:
        m3u_content = await playlist_service.generate_all_streams_playlist(
            search=search,
            include_unassigned=include_unassigned,
            base_url=base_url,
            base_url_id=base_url_id,
            format=format,
            epg_url=epg_url_for(request, db),
        )
        return PlainTextResponse(m3u_content, headers=M3U_DOWNLOAD_HEADERS)
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to generate all-streams playlist: {str(e)}"
        )


@router.get("/groups", response_model=List[str])
async def get_channel_groups(
    db: Session = Depends(get_db)
):
    """
    Get list of all available channel groups
    """
    playlist_service = PlaylistService(db)

    try:
        groups = await playlist_service.get_channel_groups()
        return groups
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to retrieve channel groups: {str(e)}"
        )
