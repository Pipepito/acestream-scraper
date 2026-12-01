# Backend agent guide

These instructions extend the repository root `AGENTS.md` for work in `backend/`.

## Commands

Run from the repository root unless a command says otherwise:

```bash
python3 -m venv backend/venv
source backend/venv/bin/activate
pip install -r backend/requirements.txt
cd backend && uvicorn main:app --reload --host 0.0.0.0 --port 8000 --no-proxy-headers
PYTHONPATH=backend backend/venv/bin/pytest -q backend/tests
PYTHONPATH=backend backend/venv/bin/pytest -q backend/tests/test_channels.py
PYTHONPATH=backend backend/venv/bin/pytest -q backend/tests/test_channels.py::test_name
PYTHONPATH=backend alembic -c backend/migrations/alembic.ini history
PYTHONPATH=backend alembic -c backend/migrations/alembic.ini upgrade head
```

`python backend/run_tests.py <group>` supports `channels`, `tv`, `epg`,
`scrapers`, `search`, `playlists`, `config`, `health`, `warp`, and `coverage`.

## Architecture

- `main.py` owns the FastAPI lifespan, database initialization, router mount,
  scheduler registration, deferred migration scheduling, and SPA fallback.
- `app/api/api.py` is the router wiring point. Endpoint modules should validate and
  delegate, not accumulate domain or persistence logic.
- `app/services/` owns business behavior; `app/repositories/` owns DB-only access;
  `app/schemas/` owns request/response DTOs.
- `app/models/models.py` is the main SQLAlchemy model hub. Additional operational
  models live beside it. `Base` comes from `app/config/database.py`.
- `app/scrapers/` implements `BaseScraper`, HTTP, and ZeroNet strategies.
- `app/tasks/` contains work invoked by APScheduler tasks registered in `main.py`.
- Public API routes are under `/api/v1`; compatibility aliases are intentional.
  The public M3U route `/playlists/m3u` is not under `/api`.

## Database and startup invariants

- Observe the entrypoint's per-boot WARP release before catalogue startup. Retry
  submits a private recovery request, never launches daemons from the API. Keep
  WARP waiting cancellable, database work protected on shutdown, and clock hints
  advisory. See `docs/ops/startup-recovery.md`.
- The entrypoint's coordinator owns the WARP kill switch (`warp_guard.py`). The
  app only reads its state (from nftables, never inferred) and holds the block
  before restarting the daemon. Reconnect is a request the coordinator carries
  out; the app never disconnects for it and never stands the guard down.

- Production schema ownership belongs to Alembic. Add a revision for model changes,
  and test both a fresh upgrade and an upgrade from the relevant prior revision.
- `initialize_database()` migrates a legacy v1 SQLite database in two phases. Small
  tables move during startup; EPG programs are copied later in resumable batches.
  Never move the large copy back into the blocking startup path.
- Existing stamped databases are backed up and upgraded to Alembic head by
  `initialize_database()`. Keep deployment/preflight and upgrade-path tests aligned.
- Startup runs in a background boot task, with blocking DB work in a thread. The
  SPA and authenticated startup diagnostics stay available on failure; other APIs
  and public health return 503 until ready. Preserve the per-database process lock,
  confirmed backup-first staged recovery, and interrupted-recovery marker. See
  `docs/ops/startup-recovery.md`. Never expose raw exceptions or DB values in
  downloadable diagnostics.
- Preserve migration checkpointing, keyset pagination, deduplication, retention
  filtering, and shutdown cancellation in deferred EPG migration work.
- Use timezone-aware UTC datetimes throughout models, schemas, services, and tests.

## Tests

- `backend/pytest.ini` turns warnings into errors. Use supported library APIs and
  keep the TestClient's `httpx2` dependency installed alongside application
  `httpx`. Deliberate warning cases use a local category/message `pytest.warns`
  assertion; never blanket-ignore deprecations, SQLAlchemy or resource warnings.
- Most tests use `backend_runtime`, `client`, and `db_session`, which bind a temp
  SQLite database and create schema quickly.
- Migration-sensitive behavior uses `alembic_backend_runtime`, `alembic_client`,
  and `alembic_db_session`, which provision through `alembic upgrade head`.
- The fixture harness rebinds the lazy engine and invalidates cached settings; do
  not reintroduce module-reload-based runtime setup.
- Import config/models lazily inside fixtures when binding order matters.
- Add focused regression tests next to the affected domain, then run the relevant
  group plus migration/contract tests when schemas or startup change.

## API and security

- Type endpoint inputs/outputs with Pydantic DTOs and keep OpenAPI accurate.
- Preserve optional `API_TOKEN` behavior and frontend token compatibility.
- Outbound scrape and EPG URLs cross a trust boundary. Reuse the existing SSRF
  validation and redirect checks; do not bypass them for convenience.
- Avoid leaking upstream response bodies, credentials, tokens, local paths, or
  infrastructure details in API errors and logs.
- Move blocking network/filesystem/CPU work off the async event loop.

## Tuner and player media selection

- Tuner candidates include stored `url:` HTTP/broadcaster sources alongside valid
  AceStream IDs, using the same freshness rules. HTTP input resolves at startup
  through `PlayerHTTPSource` and is stream-copied to MPEG-TS by FFmpeg, retaining
  headers/SSRF guards and cleanup within the existing tuner slot/budget. HTTP
  probes verify packets independently of engine configuration and may run while
  HTTP playback is active; never infer online status from import or eligibility.

- Stable tuner channel URLs rank active, valid sources by freshness: recent online,
  stale online, then unknown/stale offline. Recent offline is excluded (except a
  source a person chose, below); future timestamps are stale. Freshness is six hours; bitrate breaks ties within each
  group. Recent playback failures still deprioritize sources. Startup retries
  retain one tuner slot and close every failed
  engine session. Default midstream failures end the response for client reconnect;
  deprioritize recently failed sources. Only explicit experimental transcoding
  enables recovery within the connection through FFmpeg with new table
  versions and discontinuity signalling; never concatenate raw source bytes. Keep
  one tuner slot, bounded retries, and deterministic process/source cleanup.
- «Starts with» (`services/tuner_first_source.py`, `POST`/`DELETE
  /tuner/channel/{id}/first-source`): a source a person chose goes first for the
  next opening of that channel from that device, even if recently offline, unless
  the relay saw it fail in the last 60 s (`set_aside_sources.failed_recently`, measured from the
  failure itself: the relay's longer cooldowns only reorder). The key is the client IP the app sees:
  clients entering through the Docker gateway share one choice. It lasts 30 s and
  only that opening: Kodi's HEAD and both GETs must see it, so a GET does not use
  it up; the first GET to end leaves `STOP_LINGER_SECONDS` for the second, the next
  end spends it, and the relay giving the chosen source up spends it at once
  (independent of the failure memory). Refreshed candidates leave it out: never
  back to it. Process memory only. Keep the ordering in the service, not the route.
- `GET /api/v1/player/streams` gives each relay a `source_state`: `probing` from
  the moment the relay books a source (`RelayRegistry.select_stream`) until that
  source delivers its first bytes, `playing` after (`source_playing`), and
  `probing` again on every automatic switch. Bytes the route sends of its
  own never count. Browser sessions give null.
- Bitrate/audio probes must stay bounded and restrict every HTTP redirect to the
  engine host before issuing it. ffprobe consumes a byte sample through stdin,
  never an upstream URL. Missing metadata is unknown, not zero bitrate.
- Browser session sharing includes the selected audio track. An audio change must
  not change another viewer's session, evade capacity limits, or leak an engine
  session. Parse input audio tracks only, excluding ffmpeg output declarations.

- Status probes use unique PIDs, but native AceStream 3.2.11 stop affects viewers
  of the same source despite distinct PIDs. Preserve the active-playback guard
  before probing and before cleanup, the shared single-probe priority queue and
  cooldown. Playback checks precede individual checks, then scheduled/bulk scans;
  skip freshly checked scan entries. Stable tuner GETs refresh alternatives in the
  background; HEAD must not start probes. See `docs/ops/stream-check-pid.md` for live evidence.

## Playback routing

`GET/PUT /api/v1/config/playback-routing` persists `use_acexy` and `acexy_url`
as one JSON setting. Direct mode is the default. Web-player and tuner factories
use `playback_client_from_settings`; engine health/probes remain direct.
Acexy mode reads MPEG-TS from `/ace/getstream?id=…` with no PID or engine JSON
start/stat/stop calls. The session retains its Acexy ownership flag across
configuration changes so cleanup never stops another proxy client. Remote
players use the server relay in Acexy mode, bypassing saved custom link formats;
direct mode honors their formats and adds a unique PID to direct engine links.
Existing shared browser sessions retain their route until teardown. See
`wiki/Remote-Players.md#playback-routing` for operator behavior.

## Diagnostic exports

`GET /api/v1/system/diagnostics` must remain DB-independent, authenticated by the
normal API-token dependency, and available while startup is failing. Export only
fixed, bounded regular-file tails; reject symlinks/devices and mask credentials.
Never add a Docker socket, arbitrary file path input, environment dump or DB export.
See `docs/ops/runtime-diagnostics.md` for capture and retention behavior.


## Dedicated checking engine and playback ownership

`ENABLE_ACESTREAM_CHECK_ENGINE=true` opts bundled-engine images into a second
persistent supervised engine (state `/var/lib/acestream-check`, HTTP 6880,
legacy API 62063, P2P 8622). Alternatively, `ACE_CHECK_ENGINE_URL` selects an
external checker. Never fall back to playback when a configured checker fails;
preserve previous channel results. Keep checker supervision, controls and logs
independent; checker outage must not fail whole-container health. Direct playback
uses process-wide source ownership leases across clients; serialize starts with
final stops, release exactly once, and preserve session ownership across settings
changes. Acexy owns its sessions. See `docs/ops/stream-check-pid.md`.

Tuner HLS input selects the highest advertised resolution, then bandwidth, and
retains only the selected variant’s media groups through the guarded proxy.
`tuner_plex_compatible_audio` is opt-in for stable TV channel relays: convert all
audio tracks to stereo AAC/LATM while copying video. It applies to HTTP, direct
engine and Acexy sources within existing startup/slot/ownership limits. Combined
with experimental recovery, use LATM in that encoder rather than encoding twice.
Legacy single-source tuner links remain direct. See `wiki/Media-Servers.md`.


TV channel stream preferences override automatic freshness/bitrate ranking for
eligible sources. Recent offline, inactive and unsupported sources remain excluded;
recent relay failures still deprioritize a preferred source. Unordered streams
follow saved preferences using existing automatic ranking. Reassignment clears the
old channel preference. Reorder saves require the complete original snapshot and
serialize before reading it; stale edits return 409. See `wiki/Media-Servers.md`.


## Built-in recordings

Recordings are opt-in with an explicit persistent `RECORDINGS_DIR`. Keep DVR
capture on its dedicated coordinator, outside the maintenance FIFO; prioritize
scheduled capture over local MP4/AAC preparation. Preserve direct-engine source
leases, guarded HTTP input, control-pipe/process-group cleanup, journal recovery,
stop intent and immutable guide snapshots. Never replace originals during
conversion or delete protected/active/reader-held media. File routes retain the
optional API-token policy and descriptor-relative no-follow access. Recordings
is a main navigation destination; scheduling is TV-channel-only. See `wiki/Recordings.md` and
`docs/ops/recordings.md` for limits, qualification and rollback.
