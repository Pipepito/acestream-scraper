# CLAUDE.md

## Private infrastructure authority

Jenkins pipelines and trusted host tooling live in the private
`Pipepito/acestream-scraper-infra` repository. There are no active pipeline sources
in this application repository. Jenkins deploys an owner-reviewed infrastructure
commit as fixed definitions and a checksum-verified tool bundle. Public files,
including any reintroduced Jenkinsfile, cannot select host policy. App tests,
local development commands, dependency manifests and runtime Dockerfiles remain
public. Do not restore retired Jenkins orchestration here. Use
`docs/ops/jenkins-ci.md` for the public CI contract and the private repository for
pipeline changes, policy tests, deployment and release commands. Named runner and publishing helpers below belong to that private repository.
Their public equivalents, where retained for local use, never select host policy.


This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Common Commands

Channel categories are stable, owned assignments; On now uses complete current
programme genres. Preserve ordered/language-tagged XMLTV categories, legacy scalar
compatibility, source-qualified logos and explicit stale-checked category review.
Manual clears remain protected; channel cards prefer saved/guide logos before
illustrations. See `docs/dev/tv-categories.md` and `wiki/TV-Categories.md`.

Backend (run from repo root unless noted):

- Install: `python3 -m venv backend/venv && source backend/venv/bin/activate && pip install -r backend/requirements.txt`
- Dev server: `cd backend && uvicorn main:app --reload --host 0.0.0.0 --port 8000 --no-proxy-headers` (the app's `ForwardedHeadersMiddleware` owns `X-Forwarded-*` trust)
- Full pytest suite: `PYTHONPATH=backend backend/venv/bin/pytest -q backend/tests`
- Single file: `PYTHONPATH=backend backend/venv/bin/pytest -q backend/tests/test_channels.py`
- Single test: `PYTHONPATH=backend backend/venv/bin/pytest -q backend/tests/test_channels.py::test_name`
- Curated v2 runner: `python backend/run_tests.py [name]` (groups: channels, tv, epg, scrapers, search, playlists, config, health, warp; or `coverage`)
- Alembic (always run from repo root with PYTHONPATH set so `backend/` is importable):
  - History: `PYTHONPATH=backend alembic -c backend/migrations/alembic.ini history`
  - Upgrade: `PYTHONPATH=backend alembic -c backend/migrations/alembic.ini upgrade head`

Frontend (`cd frontend`):

- Install: `npm ci`
- Dev (proxies `/api` → `:8000`): `npm start` (Vite, port 3000)
- Build for backend serving: `npm run build:backend` (runs `vite build` then copies `dist/` → `backend/frontend_build/` via `scripts/copy-build.js`; set `COPY_BUILD_SOURCE`/`COPY_BUILD_DESTINATION` to override)
- Tests: `npm test` (Jest + RTL); single file: `npm test -- Dashboard.test.tsx`

End-to-end (Playwright, Firefox; root `e2e/`, own npm package — see `e2e/README.md`):

- Once: `cd e2e && npm install && npm run browsers`
- Stack (engine + Acexy container on arm64, kubo IPFS gateway on :8080): `npm run stack:up` / `npm run stack:down [-- --volumes]`
- Backend from source with an isolated DB under `e2e/.stack/` and a fresh SPA build: `npm run backend:start` (`E2E_RESET_DB=1`, `E2E_SKIP_FRONTEND_BUILD=1`); stop with `npm run backend:stop`
- Whole journey: `npm test` (serial, one worker); one journey: `npx playwright test tests/03-scraper.spec.ts`; against the containerised app on :8001: `npm run test:docker`; fail on any observed error: `E2E_STRICT=1 npm test`
- Scenario data lives in `e2e/scenarios/*.json` (`E2E_SCENARIO=<name>`), validated by `e2e/src/scenario/schema.ts`. Not part of the required `PR Validation` checks.

Cutover / CI:

- Quick canonical suite (backend contracts + key frontend tests + frontend build): `bash scripts/ci/run_v2_test_suite.sh --profile quick` (or `--profile full`)
- Same target via the cutover wrapper: `bash scripts/ci/run_cutover_required_checks.sh --profile quick`
- Strict legacy-path guard: `bash scripts/ci/assert_no_legacy_paths.sh --strict`
- Pre-deploy DB safety check (creates timestamped backup under `config/backups/`): `bash scripts/ops/preflight_v2_deploy.sh`
- User docs: GitHub Pages serves `main/docs`; Jenkins does not push a Pages branch. Prepare the shared extraction helper with `bash scripts/ci/prepare_pages.sh` and commit `docs/recipes/`. `bash scripts/ci/validate_command_builder.sh` checks runtime options against container defaults. The manual release job mirrors `wiki/` after successful non-dry-run latest promotion; the private infrastructure repository owns wiki preview and publication tooling. Docker Hub overview text in `docs/dockerhub/` is published manually. Edit `runtime-options.json` when ports/env/flavors change; `app.js` only when a rule changes.

Docker:

- `docker compose up -d` (uses `pipepito/acestream-scraper:latest` = `scraper-acestream-acexy` payload; published flavors: `scraper`, `scraper-acestream`, `scraper-acexy`, `scraper-acestream-acexy`, `scraper-outpace`)
- Optional ZeroNet sidecar: `docker compose --profile zeronet up -d`
- Docker packaging tests (manifest schema, build-arg derivation, installer layout, engine runtime smoke; the installer/smoke tests build images with Docker buildx): `PYTHONPATH=backend backend/venv/bin/pytest -q backend/tests/docker`
- Docker manifest + vendored payload validator (schema, `docker/vendor/**/SHA256SUMS`, mirror URLs): `python3 scripts/ci/validate_docker_manifest_metadata.py`

Branching and release flow (adopted 2026-08-28):

- `develop` is the permanent pre-release branch; feature PRs target `develop`. `main` is the release branch. Both are protected (PRs only, required status `PR Validation / develop` or `PR Validation / main`, no force-push/deletion); only the owner may bypass the PR and status rules, and only on `develop`. PRs into `main` are accepted only from `develop` — the private PR pipeline fails any other head. Releases are cut with a `develop` -> `main` PR; hotfixes go through `develop` too.
- All PRs use the administrator-managed private PR pipeline and pinned private infrastructure helpers. The complete backend/frontend suite runs automatically for every PR in a restricted container (no network, credentials or Docker socket) and reports tests and coverage on the PR. Installing proposed dependencies and building images run on the build host, so they stay in the separate authorized job for an exact head/base/target: automatic for verified owner PRs, owner-approved for anyone else, and requested only when the change reaches build or dependency inputs. The required status waits for whatever the change needs. See `docs/ops/jenkins-collaborator-safety.md`; editing repository files alone does not activate this boundary.
- PR, trusted `develop`, and release pipelines share the FIFO `acestream-scraper-nuc-docker` lock for their full run. Acquire it in the enclosing stage options before allocating an agent, and keep workspace cleanup inside that stage. The NUC has four executors but only one safe Docker/BuildKit workload slot; later jobs wait instead of pruning images or caches from an in-flight job, and new revisions never abort the lock holder. Approval waits hold no executor or Docker lock; each automatic/approved workload retains the lock through cleanup. Shared cleanup retains two recently used dependency runners and warm build cache; below 8 GiB free it escalates to evict unneeded CI runners and recent cache. Current-job keeps, container images, unrelated images and volumes remain protected; reclamation failures are visible.
- Every push to `develop` runs the private develop pipeline. Its private selector compares the last successful build; known documentation-only changes do not publish images. Application changes run the full suite and Docker/runtime smokes. Only the current protected develop revision can publish floating `develop*` tags. Publication previews and policy tests live in the private infrastructure repository; public application checks remain available here.
- `version.txt` records the selected release version without a `-dev` suffix (`v2.3.0` for this cycle). Update it through a PR into `develop` when choosing the next release. Development publication uses only floating `develop*` tags; versioned tags and `latest` remain exclusive to manual release from `main`. The existing rejection of accidental `-dev` versions in release mode remains a defensive guard.
- Releases stay manual: Jenkins job `acestream-scraper-release` (the private release pipeline, runs from `main`; params `CONFIRM_RELEASE`, `DRY_RUN`, `PUBLISH_LATEST`) pushes `:vX.Y.Z`, `:vX.Y.Z-<flavor>` and the flavor tags; `PUBLISH_LATEST=true` retags the canaried version manifest to `:latest` via the private promotion helper. Details: `docs/ops/jenkins-ci.md`.

## Frontend viewing and mobile checks

- `/live-tv` is the viewing catalog: one `Browse` list with a `TV channels | Streams | Events` toggle (`?list=tv|streams|events`, search in `?q=`), direct channel links (`?channel=<id>`), no pagination. TV channels mode renders the whole catalogue with Now/Next from the single batched `GET /api/v1/tv-channels/now-next` (`useNowNext`; rows fall back to per-channel guide queries only when that read fails), Streams mode pages 50 at a time through `useStreamPages` with a Show more button and an end-of-list sentinel, Events mode reuses the dashboard's event preferences. The playing channel's streams are visible chips (`SourceChips`, `StreamPlayerDialog.sources`); the old Stream dropdown is gone. Components live in `components/livetv/`. TV Channels remains the management inventory.
- `ChannelPlayerDialog` wraps `StreamPlayerDialog` with TV context, stream selection, and the schedule. Copy/remote actions follow the selected stream.
- `cd e2e && npm run test:mobile` runs the standalone mocked-API browser suite across phone, tablet and desktop sizes. See `e2e/README.md`; actual media playback still needs the live stack.

## Architecture

### Top-level layout

`backend/` (FastAPI app, source of truth for runtime) and `frontend/` (React 18 + TypeScript + Vite + MUI v5) are the only canonical app paths. The backend serves the built SPA from `backend/frontend_build/` at `/`; the frontend's build script writes there. Legacy root entrypoints have been retired — `scripts/ci/assert_no_legacy_paths.sh --strict` enforces this.

### Backend startup sequence (`backend/main.py`)

1. `app.config.settings` loads canonical environment names through pydantic-settings. v2.1 retains the six legacy names with name-only deprecation warnings; nonempty canonical names win. See `docs/release/v2.1-release-notes.md` before upgrading an older deployment.
2. `lifespan()` starts a background boot task; `initialize_database()` runs in a worker thread while the SPA and database-independent `/api/v1/startup` endpoints are already available. Normal APIs and health return 503 until boot succeeds. Startup failures keep the diagnostics/recovery screen available instead of terminating the server. A per-database advisory lock allows one app worker. See `docs/ops/startup-recovery.md` for confirmed backup-first recovery, recovery markers, and diagnostic privacy:
   - If a v1 SQLite db exists at `LEGACY_DATABASE_URL` and is not yet marked `.migrated`, `migrate_database.DatabaseMigrator.run_migration()` performs the *foreground* half of the v1→v2 migration in-process: it provisions the v2 schema through Alembic (`app.config.database.provision_schema`), copies the small tables (URLs, sources, TV/EPG/acestream channels, string mappings, settings), records the EPG programs as deferred work in `<acestream.db>.migration.json` (with the v1→v2 `epg_channels` id map) and archives the v1 file as `acestream.db.migrated`. It never copies `epg_programs` — that table can hold millions of rows and used to block startup (dashboard unreachable, container unhealthy).
   - Then it always calls `provision_schema()`: a missing file is provisioned, a db with application tables but no `alembic_version` (what the pre-2026-08-29 migrator's `create_all` left behind) is stamped with the head first, and an existing stamped db is upgraded to head. When the recorded revision differs from the head, startup first copies the SQLite file to `<db dir>/backups/<UTC stamp>-pre-upgrade-<from>-<to>/scraper.db` (sqlite3 online backup) and logs one "Upgrading v2 database schema" line. One copy is kept per `<from>-<to>` pair — an existing copy for the same pair is reused, so a container that Docker restarts against a failing upgrade does not write a new full copy per boot — and nothing under `backups/` is ever pruned automatically. An upgrade failure stops normal startup and leaves the recovery screen available; there is no `create_all` fallback. Startup then runs `backfill_scraped_url_flags()` to repair NULL `scrape_bare_ids` values left by the older migrator.
3. `api_router` is mounted at `/api/v1`. `GET /api/v1/system/services` reports each sidecar (AceStream engine, Acexy, IPFS, ZeroNet, WARP) as installed/enabled/running from `IMAGE_HAS_*`, `ENABLE_*` and a live probe; `POST /api/v1/system/services/{name}/restart` asks `entrypoint.sh`'s supervisor to relaunch a service it manages (pid/restart marker files under `SUPERVISOR_RUN_DIR`, default `/run/acestream-scraper`). AceStream uses a persistent `supervise_engine` loop on all platforms: every process exit, including exit 0 and repeated startup failures, is retried after `SUPERVISED_RESTART_DELAY_SECONDS` (minimum 1 second). The System status Services panel also offers Start/Stop (`POST /api/v1/system/services/acestream/{start,stop}`); these and engine Restart atomically queue a command for the supervisor, which alone signals the child process group. Stop suspends recovery until Start/Restart or container restart; the supervisor stays alive and the healthcheck accepts an intentional stop. Packaged engine launchers run in the foreground; a custom `ACESTREAM_START_COMMAND` must do the same (no daemon/background flags). Other sidecars retain `supervise_service` and its fast-exit budget. The System status page renders this as the Services section. Routers include a backward-compatible alias: `/api/v1/channels` and `/api/v1/acestream-channels` route to the same router (kept for parity tests).
4. A non-API public M3U route is exposed at `/playlists/m3u` (no `/api` prefix) for user-friendly playlist URLs, and `tuner_endpoints.hdhr_router` is mounted on `app` (not on `api_router`) so `/tuner/*` carries no API token — media servers cannot send one. That router's own `Depends(require_tuner_network)` gates every route on `TUNER_ALLOWED_NETWORKS` instead, checking the raw peer and the forwarded client; the SPA fallback skips `/tuner` so an unknown tuner path answers JSON 404, not `index.html`.
5. SPA fallback: a `StarletteHTTPException` handler returns `frontend_build/index.html` for any non-`/api` 404, enabling client-side routing.
6. APScheduler (`task_service`) is started in the same `lifespan()` right after `initialize_database()` (`task_service.start()` followed by one `task_service.add_interval_task(...)` per job) and stopped with `task_service.shutdown()` when the lifespan exits. Registered interval jobs, in registration order: activity-log cleanup (24h), EPG refresh (every `epg_refresh_interval` hours, default 6), EPG program cleanup (1h — `EPGService.purge_expired_programs()` deletes programs that ended more than `EPG_PROGRAM_RETENTION_HOURS` ago, default 24, negative disables), URL scraping (every `rescrape_interval` hours, default 24), channel cleanup (24h), channel status (every `channel_status_interval` minutes, default 60), media-server sync (10m — `media_server_sync`, `app/tasks/media_server_sync_task.py`). The three settings-driven periods are read once at startup by `main._configured_intervals()` (falling back to 24h/6h/60m if the settings read fails); `task_service.reschedule_task()` applies a later change without a restart. Edit intervals in `main.lifespan()` — there is no separate `start_background_tasks()` function and no `@app.on_event` hooks. After the interval jobs, `_schedule_deferred_migration()` queues the one-off task `v1_epg_programs_migration` (`app/tasks/legacy_migration_task.py` → `DatabaseMigrator.run_deferred_migration()`) whenever `acestream.db.migration.json` still has pending/checkpointed EPG programs; it copies them in 2000-row batches with keyset pagination, skips programs that ended more than `EPG_PROGRAM_RETENTION_HOURS` before the run (counted as `stale`), dedupes on (channel, start, end, title) against rows the periodic EPG refresh may already have inserted, checkpoints after every commit, stops cleanly on `task_service.shutdown_event` and resumes on the next start. Progress is visible on `/api/v1/background-tasks/status` (`progress` field) and the dashboard's Background Tasks card. `player_service.start()` (sweeps stale HLS session dirs left by a previous run — an unreadable `PLAYER_HLS_DIR` only logs a warning — then launches its own 5s reaper/stats loop) is awaited inside the lifespan's `try:`, so a player failure still runs the `finally` and shuts the scheduler down; `await player_service.stop()` runs in the `finally` block, before `task_service.shutdown()`, tearing down every live session (SIGKILL, no grace period) so shutdown fits the container's stop grace period.

### Backend module shape (`backend/app/`)

- `api/api.py` is the only place routers are wired. Endpoint modules under `api/endpoints/` are thin and call services.
- `services/` holds business logic — one module per domain (channels, tv channels, EPG sources/channels/programs, scrapers, search, playlists, stats, activity log, dashboard config, WARP, streams, task scheduler, player, remote players, etc.). Endpoints inject `Session` via `Depends(get_db)` and instantiate the relevant service.
- `services/player_service.py` owns every live web-player session: one shared ffmpeg process per channel (video `copy`, audio to AAC, HLS out), keyed by `content_id` and audio selection so concurrent viewers of the same channel and audio track join one session instead of spawning another. `app/api/endpoints/player.py` (mounted at `/api/v1/player`) is a thin DTO layer over it — `POST /sessions` does its DB read (engine URL) and the engine's start call in `run_in_threadpool` and maps `PlayerLimitReached` to `APIError` (409 `PLAYER_LIMIT_REACHED`) — the only HTTP error it raises. An engine refusal or outage is *not* an HTTP error: the session comes back with HTTP 200 in state `error` carrying `engine_refused`/`engine_unavailable` and a message the dialog shows with a Retry (the 502 `ENGINE_REFUSED`/`ENGINE_UNAVAILABLE` codes belong to the tuner routes). Any session that enters `error` releases its ffmpeg process and engine stream immediately, because only `starting`/`ready` sessions count toward `PLAYER_MAX_SESSIONS`. The HLS playlist/segment routes are async and touch no DB. Backend tests spawn `backend/tests/fake_ffmpeg.py` (a small Python script that writes real HLS segments) in place of a real ffmpeg binary via `PlayerService(ffmpeg_path=...)`, so the whole lifecycle runs against a real child process without needing ffmpeg installed.
- `services/remote_players/` is the VLC/Kodi domain: `base.py` (the `PlayerDriver` protocol, `PlayerProbe`/`PlayerStatus` DTOs, the `PlayerUnreachable` / `PlayerAuthError(kind)` / `PlayerCommandError` hierarchy, `make_driver()` and `new_client()`), `vlc.py` and `kodi.py` (one driver each, both taking an injectable `httpx.Client` so tests swap in an `httpx.MockTransport`), `service.py` (`RemotePlayerService`: host validation, `tuner_access`, probe/status/play/command, and `resolve_stream_url` — `base_url_id` set means the player is handed that named stream link, null means the server relay `{public_base_url}/tuner/stream/{content_id}.ts`) and `scan.py` (the asyncio connect-scan behind `POST /scan`: `validate_scan_request` enforces a private CIDR of at most 1024 addresses and at most 8 ports, `default_scan_cidr` guesses `<client>/24`). Every driver calls `validate_lan_target(host, resolve=True)` immediately before each outbound request and builds its client with `follow_redirects=False` and a 5s/2s-connect timeout. `app/api/endpoints/remote_players.py` (mounted at `/api/v1/remote-players`; `_client_factory` is the monkeypatch seam) is the DTO layer over it and owns the error mapping, which deliberately never returns 401 — that stays the API token's: `PlayerUnreachable` → 502 `REMOTE_PLAYER_UNREACHABLE`, `PlayerAuthError` → 502 `REMOTE_PLAYER_AUTH` with `context.kind` (`no_password`/`wrong_password`), `PlayerCommandError` → 400 `REMOTE_PLAYER_COMMAND_FAILED`, a rejected host → 422 `REMOTE_PLAYER_HOST_FORBIDDEN`, a rejected scan → 422 `SCAN_CIDR_NOT_PRIVATE`/`SCAN_TOO_LARGE`. Player passwords are stored as-is (documented in `wiki/Remote-Players.md`), never logged, and never returned — the API reports `has_password` instead.
- `services/tuner_service.py` + `app/api/endpoints/tuner.py` are the HDHomeRun tuner domain. The endpoint module exports **two** routers: `hdhr_router` (prefix `/tuner`, mounted on `app`, token-free, allowlist-gated) carries `discover.json`, `lineup.json`, `lineup_status.json`, `lineup.post`, `device.xml`, `stream/{content_id}.ts`, `guide.xml`, `playlist.m3u`, `epg.xml` and, **always last in the file**, the catch-all `/tuner/{path:path}` JSON 404 — a route added below it would be unreachable; `router` carries only `GET/PUT /settings` and `GET /status` and is included in `api.py` under `/api/v1/tuner`, so those two *are* token-gated. DB-touching handlers are sync `def` (a relay must not hold a request-scoped session, so `_engine()`/`_tuner_count()` open their own). `TunerService` owns the lineup: active `TVChannel`s with ≥1 stream in curated playlist order, metadata representative `sort_streams_curated(...)[0]`, stable playback URL `/tuner/channel/{tv_channel_id}.ts`, `GuideNumber = channel_number` when set and unclaimed else `fallback_base + tv_channel.id` (`fallback_base = max(1000, max(explicit)+1)`), capped at `tuner_max_channels`; plus `lineup_fingerprint()` / `guide_fingerprint()` for the sync job. Settings live in `SettingsRepository` as `tuner_device_id`, `tuner_friendly_name`, `tuner_count` (4), `tuner_max_channels` (450), `tuner_only_online`. `build_guide_xml` reuses `EPGService`'s `epg_channel_lookup` / `programs_in_window` / `programme_xml_lines` helpers — `/api/v1/epg/xml` output must stay byte-for-byte identical, and a test pins that.
- `services/media_servers/` is the Jellyfin/Plex domain: `base.py` (shared `httpx.Client`, `guard()`, `decode_json()`, the `MediaServerUnreachable` / `MediaServerAuthError` / `MediaServerError` hierarchy), `jellyfin.py` (API-key client that upserts an HDHomeRun `TunerHostInfo` and an XMLTV `ListingsProviderInfo`, then triggers the `RefreshGuide` scheduled task), `plex.py` (owner-token client: DVR lookup and `reloadGuide`; connecting is instructions-only) and `service.py` (`MediaServerService`: base-URL validation through `validate_lan_target`, test/connect/refresh/status/disconnect, `record_result()`/`current_fingerprints()` and `sync_if_changed`). `app/api/endpoints/media_servers.py` (mounted at `/api/v1/media-servers`) is the DTO layer and owns the error mapping: `MEDIA_SERVER_UNREACHABLE`/`MEDIA_SERVER_AUTH`/`MEDIA_SERVER_ERROR` → 502 with the upstream status in `context`, `MEDIA_SERVER_NOT_CONNECTED` → 409, `MEDIA_SERVER_URL_FORBIDDEN` → 422. `last_sync_status` is one of `ok|error|never|manual` (`manual` = the lineup changed but Plex must rescan by hand, and it deliberately leaves `last_sync_at` alone). The `media_server_sync` job compares the current fingerprints with the stored ones and refreshes at most every `MEDIA_SERVER_MIN_REFRESH_MINUTES` (30, `0` disables); a manual `POST /{id}/refresh` bypasses the debounce. API keys and Plex tokens are stored as-is, never logged, never returned (`has_api_key`).
- `models/models.py` is the SQLAlchemy model hub; some additional models live in sibling files (`activity_log.py`, `dashboard_config.py`, `background_task_status.py`). `Base` comes from `app/config/database.py`.
- `repositories/` — DB-only access helpers (no business logic).
- `schemas/` — Pydantic DTOs for request/response.
- `scrapers/` — `BaseScraper` ABC plus `HTTPScraper` and `ZeronetScraper` concrete implementations. `create_scraper_for_url(url, url_type)` is the factory; `url_type` of `"auto"`, `"zeronet"`, or `"regular"` resolves to a `BaseURL` subclass that controls timeout/retry defaults.
- `tasks/` — function bodies invoked by the APScheduler jobs registered in `main.py`.
- `migrations/` — Alembic; mixed naming style (timestamped + hash slugs). Two recent revisions (`20260423_…align_runtime_schema`, `…align_channel_and_url_runtime_schema`) backfill the runtime model — keep them in any reset path. Tests use `tests/migration_test_utils.upgrade_to_head` rather than `Base.metadata.create_all` to ensure parity with prod.

### Test fixtures (`backend/tests/conftest.py`)

Two parallel runtimes coexist:

- `backend_runtime` / `client` / `db_session` — fast path that creates schema with `Base.metadata.create_all` on a temp SQLite file. Use for most service/endpoint tests.
- `alembic_backend_runtime` / `alembic_client` / `alembic_db_session` — provisions the temp DB by running Alembic `upgrade head`. Use this when behavior depends on real migration state (schema parity, contract tests, regression suites).

The fixtures never reload modules: `_bind_runtime_to(database_url)` re-points the lazy engine at the temp database and `_refresh_settings_cache()` invalidates the settings cache per test, while `override_get_db` / `alembic_override_get_db` inject the test session through FastAPI dependency overrides. Tests that import models or config inside fixtures should still do so lazily, after the fixture has bound the runtime.

### Frontend

- Routing is declared in `src/App.tsx` and wrapped in `components/layout/AppShell`. Pages under `src/pages/` are the route-level views; reusable components live under `src/components/`.
- Navigation has seven destinations: Watch, Recordings, Events, Channels, Connections, Settings and System, declared in `components/layout/navItems.tsx`. WARP remains directly discoverable. One stable data router, query cache, access layer and media owner serve all three presentations and both languages. Settings mounts only its selected canonical editor; `UnsavedChangesProvider` guards registered dirty/pending editors through route/query/Back navigation and document unload. Modal close uses the shared confirmation. See `docs/dev/settings-editors.md` and `docs/dev/frontend-localization.md`. W3U catalogues are a Scraper tab (`/scraper?tab=w3u`, tabs `sources|w3u|searches|exclusions`); the `Catalogues` page component renders `embedded` there without its own header. Old routes redirect through `LEGACY_REDIRECTS` in `App.tsx` (`/dashboard`, `/stats` → `/`; `/health` → `/system`; `/channels` → `/tv-channels`; `/search-new` → `/search`; `/epg/mappings` → `/epg?tab=rules`; `/catalogues` → `/scraper?tab=w3u`), and `redirectTarget()` carries the old query string (`catalogue`, `folder`) into the target. The EPG page is five tabs bound to `?tab=` (`sources` default, `channels`, `matching`, `rules`, `export`). Connections opens dedicated lazy-loaded pages in `pages/integrations/`, reusing sections from `components/integrations/` and page-scoped feedback through `IntegrationPage`. Public address, Web player, Remote players, Media servers (including tuner settings), and Telegram mount independently. `/integrations` redirects to `/integrations/public-address`. Every card follows the same rule: two visible actions, everything else (Edit, Test connection, Delete) in a `RowActionsMenu` labelled "More actions for <name>", with `useConfirm()` on Delete and on Jellyfin Disconnect only.
- Page skeleton: `PageHeader` (title, optional one-line subtitle, `actions`, `overflowActions` that collapse into a "More actions" menu on phones) → `StatusLine` (`role="status"`, measured facts only) → `ContentSection`s. Shared primitives: `components/StatusLine.tsx`, `components/ConfirmDialog.tsx` (`useConfirm()` replaces `window.confirm`), `components/RowActionsMenu.tsx` (row "More actions for X" menus), `components/epg/ScheduleView.tsx` (Now/Next + day tabs), `utils/format.ts` (`formatRelativeTime`, `formatBitrate`, `summarizeJobResult`). No hero blocks, no explanatory paragraphs: copy uses plain words, relative times ("12 min ago") and real units (Mbps/kbps).
- API access goes through `src/services/*.ts`, all built on `apiClient.ts` (axios). `@tanstack/react-query` v5 is the data layer (see `frontend/package.json`).
- Vite config (`frontend/vite.config.mts`) uses Rolldown dependency groups for React, MUI, data-grid, data, date utilities, HLS and TV Channels. Build configs use explicit ESM extensions. HLS builds pinned full-feature source modules so its code can split. Preserve dependency ownership to avoid initialization cycles; see `docs/dev/frontend-bundles.md` for upgrade and built-SPA verification.
- Dev server proxies `/api` → `http://localhost:8000`. Backend `CORS_ORIGINS` defaults to `http://localhost:3000` and accepts a comma-separated string in env (normalized in `Settings.normalize_cors_origins`).

### Media integrations: known limitations

Real constraints, not TODOs — do not "fix" them without new evidence:

- **ARM playback is not fully verified on hardware.** Both `linux/arm64` and
  `linux/arm/v7` now use the matching community
  `jopsis/acestream:v3.2.17-fix` distribution. API and startup are verified on
  ARM64, but live playback is not; ARMv7 builds and installs but has not been
  runtime-tested on real 32-bit hardware. The official Android engines remain
  Premium-gated outside AceStream's app, as the 2026-09-03 spike records, so do
  not replace the community distribution with an official engine or report a
  false app identity. Documented in `docs/ops/acestream-arm-engine.md` and
  `wiki/Docker.md`.
- **Plex channel cap.** Plex silently stops saving channel maps at roughly 450-480 channels, so `tuner_max_channels` defaults to 450 and the overflow is reported rather than published.
- **Secrets are plain text.** Remote-player passwords, Jellyfin API keys and Plex tokens are stored unencrypted in the SQLite database (single-user app, no key management). They are never logged and never returned by the API.
- **No seek.** Every stream is live: the web player, the relay and the tuner are pass-through, so there is no timeshift, pause-and-resume-from-position or recording buffer to build on.

### Docker image flavors

Every flavor ships the Outpace CLI and license. Only `scraper-outpace` configures it as the supervised engine.

The root `Dockerfile` is multi-stage with named targets `scraper`, `scraper-acestream`, `scraper-acexy`, `scraper-acestream-acexy`, `scraper-outpace`. `latest` is the same payload as `scraper-acestream-acexy`. AceStream-enabled flavors (`scraper-acestream`, `scraper-acestream-acexy`, `latest`) are platform-gated by `docker/manifests/acestream.json`, which covers `linux/amd64,linux/arm/v7,linux/arm64` (`scripts/ci/flavor_platforms.py` resolves this automatically); the baseline flavors (`scraper`, `scraper-acexy`) cover ARMv7/ARM64 as before. The manifest picks an install kind per target platform: `linux/amd64` → `executable` (native Linux engine 3.2.11 tarball); `linux/arm64` (support `stable`) and `linux/arm/v7` (support `experimental` — builds and installs, but cannot run under qemu-user and has not been runtime-tested on real 32-bit hardware) → `oci-image`, selecting the matching platform variant of digest-pinned `jopsis/acestream:v3.2.17-fix`. Both ARM variants carry Android engine 3.2.17 and a matching bionic userland, grafted under `/opt/acestream` and `/system` with this project's persistent Linux bootstrap. No chroot, `--privileged`, or extra capabilities are required. The engine is opt-in (`ENABLE_ACESTREAM_ENGINE=false` by default), so the app itself is unaffected on ARM.

Two interpreters are pinned by `Dockerfile` build args: `ARG APP_PYTHON_VERSION=3.13` is the app's Python (`python-deps` and `runtime-base` stages, so every `scraper*` flavor can track new CPython releases), while `ARG ACESTREAM_ENGINE_PYTHON_VERSION=3.10` is the x86_64 engine's Python (`acestream-installer` and `engine-python` stages) and must match `install.python_version` in `docker/manifests/acestream.json`; the Android engine used on ARM ships its own bionic CPython 3.8 and ignores both.

The amd64 engine archive is vendored under `docker/vendor/acestream/`; legacy ARM APKs and bionic `.deb`s remain under `docker/vendor/` for reproducibility (each directory has `SHA256SUMS`, with matching GitHub Release assets on the `acestream-binaries-<versions>` tag). Current ARM builds instead copy the matching platform from the digest-pinned jopsis OCI image and therefore require Docker Hub access on a cold builder. `docker/scripts/install-acestream.sh` resolves conventional archives as vendored copy → upstream URL → `mirror_urls`, sha256-verified. The `acestream-installer` stage takes `ARG TARGETPLATFORM` and `ARG ACESTREAM_SOURCE=auto` (`auto` = resolve from the manifest via `docker/scripts/acestream_manifest.py`, the shared resolver also used by `scripts/ci/derive_acestream_build_args.py`; explicit `--build-arg ACESTREAM_*` values override; `fixture` = contract-test fixture). `docker/vendor` is bind-mounted into that stage, not copied into a layer. `scripts/ci/build_multiarch_images.sh` no longer injects global `ACESTREAM_*` build-args (they would pin one engine for every platform of a multi-platform build). Bumping the pins: `docker/vendor/acestream/README.md`. The Acexy source is vendored the same way under `docker/vendor/acexy/` (`docker/manifests/acexy.json` `vendored_file`/`sha256`); the `acexy-builder` stage prefers that archive over `git clone` because the Jenkins runner's WARP egress gets refused by GitHub for anonymous clones.

The `frontend-builder`, `acexy-builder` and `ffmpeg-builder` stages run on `$BUILDPLATFORM` (static assets are platform-independent; Go cross-compiles via `TARGETARCH`/`TARGETVARIANT`; `ffmpeg-builder` cross-compiles a minimal static ffmpeg/ffprobe with Debian's cross toolchains, `docker/scripts/build-ffmpeg.sh` against the vendored source under `docker/vendor/ffmpeg/` sha256-checked against `docker/manifests/ffmpeg.json`), so multi-platform builds only emulate the Python stages. Every flavor and platform copies the built binaries to `/opt/ffmpeg/bin/` (`FFMPEG_BINARY_PATH`), powering the web player (see the player domain above); `IMAGE_HAS_FFMPEG` is set by `entrypoint.sh` from whether that path is executable. Publishes are platform-major and push by digest through the private release orchestrator and its reviewed image builder; see `docs/ops/jenkins-ci.md`.

`entrypoint.sh` enforces the install/runtime split: which binaries are installed is set by the chosen flavor (`IMAGE_HAS_ACESTREAM`, `IMAGE_HAS_ACEXY`); whether they actually start is controlled by `ENABLE_ACESTREAM_ENGINE`, `ENABLE_ACEXY`, `ENABLE_WARP`, `ENABLE_IPFS`, `ENABLE_ZERONET` (+`ENABLE_TOR`). Every amd64 and arm64 image also bundles a ZeroNet node (`docker/scripts/install-zeronet.sh`: zeronet-conservancy pinned by commit with DHT, on its own Python 3.11 and gevent 26.9.0). `IMAGE_HAS_ZERONET` is derived from the launcher's presence at runtime; state lives at `/data/zeronet`, with configuration and private state under `.node/`. The entrypoint copies legacy `sites.json` and `users.json` into `.node/private` only when absent, preserving the originals. UI uses `43110`, fileserver `26552`, and `ENABLE_ZERONET=true` defaults `ZERONET_URL` to the embedded node. Every flavor bundles the Kubo IPFS daemon on amd64/arm64 (`docker/scripts/install-ipfs.sh`, SHA-256-pinned source with reviewed Go module locks; see `docker/ipfs/README.md`; Kubo has no 32-bit ARM build, so arm/v7 ships without it and `IMAGE_HAS_IPFS` is derived from the binary's presence at runtime). `ipfs://`/`ipns://` sources are fetched through `IPFS_GATEWAY_URL` (default `http://127.0.0.1:8081` — the embedded gateway binds 8081 because Acexy owns 8080 in-container); the repo lives at `/data/ipfs` (`IPFS_PATH`). Full WARP requires `NET_ADMIN` and `/dev/net/tun` (amd64 and arm64 images); `WARP_DNS_ONLY=true` needs only `NET_ADMIN`. The current client does not require `SYS_ADMIN`; the command builder retains it for older release selections. Acexy refuses to target `localhost:6878` if the in-container engine is disabled. On ARM images the engine is launched through `/opt/acestream/start-engine` (`docker/scripts/acestream-android/start-engine`), which requires a 4 KB-page kernel (`getconf PAGESIZE` must be 4096; Raspberry Pi 5 needs `kernel=kernel8.img` in `config.txt`) and keeps state/cache/logs under `ACESTREAM_HOME=/var/lib/acestream` (mount a volume, e.g. `-v acestream-state:/var/lib/acestream`); `ACESTREAM_START_COMMAND` is unchanged for all platforms. Known ARM limitations: both ARM engines are 3.2.17 while amd64 is 3.2.11 (`platform` reports `android` on ARM), and ARM has no WebRTC transport. WARP (cloudflare-warp) is installed on amd64 and arm64 images (Cloudflare's apt repo ships both); linux/arm/v7 has no build.

## Completion validation

Before declaring a task complete, run the validation tier that matches what the
final change touches. The tiers mirror what Jenkins runs before merge, so local
effort goes where a failure can come from. `bash scripts/ci/local_gate.sh`
picks the tier with the selector Jenkins uses (`scripts/ci/classify_changes.py`)
and runs it; `--plan` only prints the commands. It compares against `develop`
and counts committed, staged, unstaged and untracked files.

| The change touches | Tier | Run locally |
| --- | --- | --- |
| Only documentation or repository metadata: `docs/`, `wiki/`, the root and nested guides, issue forms, ruleset JSON | `docs` | Documentation, Docker-docs and command-builder validators, plus the metadata validator for `.github/` data |
| Portable application sources: `backend/app`, migrations, backend tests, `frontend/`, `e2e/`, `scripts/` | `application` | The `docs` tier, the repository/Dockerfile/runtime contracts, the complete backend and frontend suite (`run_v2_test_suite.sh --profile full`) and the architecture plan dry run. A `frontend/` or `e2e/` change adds the mocked browser suite (`cd e2e && npm run test:mobile`) |
| Build, runtime or dependency inputs: `Dockerfile`, `docker/`, `entrypoint.sh`, `healthcheck.sh`, `warp-setup.sh`, the runtime helpers in `backend/*.py`, dependency manifests, `version.txt`, CI selection scripts, or any path the selector does not recognize | `images` | The `application` tier, the Docker manifest validator, every image flavour built for this machine's native platform, and the Docker packaging tests in `backend/tests/docker` |

- Other architectures are Jenkins' job. Do not emulate amd64 or ARM image builds
  locally unless the change is specific to that architecture and you are
  debugging it. Jenkins builds and starts every flavour on every platform
  before `develop` publishes, and for every pull request that reaches build
  inputs. Say in your report that cross-architecture builds were left to Jenkins.
- The live journey (`cd e2e && npm test` with the stack, see `e2e/AGENTS.md`) is
  required in the `images` tier and whenever the change alters playback,
  engines, the tuner, recordings, casting or the journeys themselves. The
  helper lists it and does not run it; the gate is not complete until it has.
- Never lower a tier by hand. When unsure, or when the helper is unavailable,
  use the higher tier. The maintainer may ask for a higher tier on any change.
- Prerequisites of the tier you are in are outstanding validation when missing,
  not passes: `backend/venv`, `frontend/node_modules`, FFmpeg for the media
  tests, Playwright browsers for the browser suites, Docker for the `images`
  tier and the live journey. Fix the prerequisite or name the exact blocker and
  ask. For Docker, tell a stopped daemon from a sandbox or socket permission
  failure, and ask the user to start it or grant access. Skipped and failed
  checks are outstanding too. Only an explicit user waiver narrows a tier.
- Quick profiles, focused tests and earlier passing runs are for iteration. They
  do not replace the tier, and completion evidence must cover the final changes.
- CI replaces `frontend/eslint.config.cjs`, `frontend/tsconfig.json` and
  `frontend/jest.config.js` with reviewed private copies. A change to any of
  them, or a new kind of imported asset, can pass locally and fail in Jenkins:
  say so in the pull request so the private copy is reviewed with it.
- Keep logs (the helper writes `.quality-reports/local-gate/`) and report the
  tier, commands, tested revision, pass/fail/skip counts, warnings and any
  remaining blockers. After a fix, rerun the failed check and every step after it.
- This authorizes local validation, not publication or shared-infrastructure
  mutation. Do not trigger/cancel Jenkins jobs, publish images, promote tags, merge,
  change Jenkins policy or prune unrelated Docker resources without the separate
  authorization required elsewhere in this guide. Keep private host policy in the
  private repository and preserve its isolation/locking requirements.

### Engineering norms (project-specific)

- Run routine project-local tests and dependency setup in `backend/venv` or
  project `node_modules` without separate conversational confirmation. Prefer
  cached dependencies on unreliable connections. Mandatory sandbox controls
  still apply; global installs and releases are outside this authorization.
- Keep validation warning-free: backend pytest fails on warnings, including
  dependency deprecations and SQLAlchemy warnings. Fix APIs, dependencies and
  resource lifecycles instead of adding global ignores or silencing console
  output. Assert deliberately exercised warnings locally with `pytest.warns`
  and a specific category/message. Preserve intentional operator notices such
  as legacy environment-alias warnings. Dependency changes require a full gate
  against current resolved CI-compatible versions, not only an older cache.
- TypeScript-only frontend: no `.js`/`.jsx` files; all components typed via named interfaces, no `any`. See `docs/dev/typescript-standards.md`.
- Backend uses Python 3.11+, pydantic v2, SQLAlchemy 2.x; type hints required; every endpoint round-trips through Pydantic DTOs and surfaces in `/openapi.json`.
- `docs/migration/development-progress.md` is the live status doc; `docs/migration/migration-strategy.md` and `docs/migration/development-phases.md` define cutover rules.

## Design Context

For frontend design guidance in this worktree, also use `docs/dev/frontend-design-checklist.md` and `docs/dev/frontend-theme-reference.md` alongside this context.

### Users
This product is for single users with little or no technical knowledge who need guidance while managing an AceStream setup. They use the interface as an operational control panel for channels, EPG data, playlists, scraper tasks, WARP, and system health, and the product should help them move through each workflow without assuming deep technical expertise.

### Brand Personality
The brand should feel bold, powerful, and operational. The voice should be clear, direct, and supportive so users feel fast, confident, and slightly delighted rather than intimidated by a technical tool.

### Aesthetic Direction
The approved UX #314 direction uses one Material UI application with exactly three
presentations: Lime, Coral/navy and Immersive cyan (first-visit/unknown fallback).
Inter is the body/control family; Lime adds Barlow Condensed headings. Local WOFF2
fonts retain system fallbacks. Each preset supports independent light/dark and
EN/ES choices. Keep administration calm, retain AceStream identity and use the
shared semantic tokens, canonical editors and component catalogue in
`docs/dev/frontend-component-catalogue.md`.

### Design Principles
- Prefer guided, low-friction flows over expert-only controls so non-technical users can complete operational tasks with confidence.
- Keep information dense but well-structured, using clear hierarchy, sectioning, and status signals to make the system feel fast and controllable.
- Make operational state obvious: health, progress, errors, and next actions should be easy to scan and hard to misunderstand.
- Implement features once in shared controllers/services/editors/messages; apply the three approved palettes, density and composition through presentation tokens. Preference changes never replace providers, drafts or media owners.
- Meet WCAG AA expectations, respect reduced-motion preferences, and use more than color alone to communicate status or meaning.


### Tuner automatic failover and media metadata

`services/tuner_playback_service.py` tries active, valid sources returned by
`TunerService.relay_stream_ids()`: recent online, stale online, then unknown/stale
offline, with bitrate ordering within each group. Recent explicit offline results
are excluded. Freshness covers the last six hours; future timestamps are stale.
Recent relay failures still deprioritize a source.
One reserved relay claim survives failed attempts; startup has per-attempt and total
deadlines. By default failures after playback starts end the response; client
reconnections prefer alternatives over sources that failed recently: 60 seconds by default, 10 minutes for a source that sent no byte in its whole start time, 30 minutes for one that died in its first minute. Each
source passes through `tuner_remux.remux_source` only when experimental transcoding
is explicitly enabled (off by default; otherwise clients reconnect after failure) with FFmpeg table versions and
discontinuity signalling, MPEG-2 video and AAC audio normalization; never concatenate
raw sources. Decoder recovery remains experimental and client-dependent. Stall detection is 25 seconds (a healthy low-bitrate source is silent up to ~16 s between engine pieces),
recovery is bounded to 45 seconds, and 30 seconds of delivery resets failure history.
FFmpeg is required only for experimental transcoding; default relays preserve source bytes.
HDHomeRun and tuner M3U use stable TV-channel URLs; raw content-ID URLs stay compatible.
When the client leaves (the server cancels the response; the cancellation reaches the
engine reader first), the final engine stop is deferred `STOP_LINGER_SECONDS` (5) so
Kodi's second GET finds the source running; a start within it parks the old session,
stopped with the source's final stop. The relay's own start/stall deadlines stop at once.
Cancelled callbacks must still own the pending session before issuing a stop.
Tuner settings expose 5–180 seconds per source and total startup (defaults 15/45),
applied to new connections. The separate engine JSON start HTTP timeout is unchanged.
Playlist's optional `per_source` entries retain filtering, guide identity and
reverse-proxy prefixes; see `wiki/Media-Servers.md` for Kodi numbering and media hints.
`stream_bitrate_service.probe_media` samples at most 2 MiB within 10 seconds during
successful broadcast checks, feeds ffprobe through stdin with only the pipe protocol,
and stores bitrate/timestamp and audio tracks through the channel repository. Missing
metadata remains unknown. Schema revision `20260906_1300` adds these nullable fields.

The player accepts optional zero-based `audio_index`, maps `0:a:<index>` to AAC, and
shares sessions only for matching channel/audio choices (default equals track zero).
Input audio metadata is discovered from ffmpeg input logging; output tracks are
excluded. Choosing audio restarts that viewer, follows normal capacity/grace rules,
and does not alter another viewer's session or a remote player's raw source URL.


### Stream status scheduling and tuner refreshes

`channel_status_interval` is a database setting (1–10080 minutes, default 60),
editable in Settings and applied to APScheduler immediately. Stable tuner channel
GETs queue a coalesced, bounded background refresh through `tuner_probe_service`;
newly online candidates join the recovery budget. Active TV relays repeat refreshes
every 60 seconds and after failures, retaining the shared queue and ownership guards; each refresh checks only the next three relay candidates not checked in the last 10 minutes and stops when the viewer leaves. HEAD and raw
content-ID relay URLs do not launch refreshes. Browser playback of an assigned
stream also queues a TV-channel refresh. Status probes share one global priority
queue (TV playback, individual manual, then scheduled/bulk), with a two-second cooldown after cleanup and a ten-second
backoff after engine unavailability. Waiting background work yields to new
interactive requests; running probes finish cleanup. Scheduled scans reread
committed status and skip channels checked since the scan began or within 30
seconds. Native engine 3.2.11 was live-tested on 2026-09-06: distinct PIDs do not isolate stop for the same source. Skip sources
owned by the relay/web player and recheck ownership before cleanup; do not remove
this protection based on distinct session URLs. See `docs/ops/stream-check-pid.md`.

## Playback routing

Tuner candidates include stored `url:` HTTP/broadcaster sources alongside valid
AceStream IDs under the same freshness rules. `tuner_http_source` resolves through
the shared guarded `PlayerHTTPSource` and stream-copies media to MPEG-TS with
FFmpeg, preserving the tuner slot, startup budget and cancellation cleanup.
HTTP-only channels need no engine; HTTP probes may run during playback and only
verified packets establish online status. Startup fallback can cross source types;
default midstream failure still requires client reconnect. See `wiki/Media-Servers.md`.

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

## Runtime diagnostic downloads

Every container flavour captures bounded stdout/stderr in separate scraper,
service and entrypoint logs in `LOG_DIR` via
`backend/capture_logs.py`, installed beside the entrypoint. Docker console lines
have service tags; local capture content stays unchanged. WARP TRACE/DEBUG/INFO
records are hidden from Docker's console but retained in `warp.log`; issues,
lifecycle messages and other services' output remain visible. Preserve child PIDs,
exit codes and supervisor cleanup when modifying capture. The authenticated
`GET /api/v1/system/diagnostics` ZIP export is DB-independent and available during
startup failures; System status exposes the download. Keep file selection fixed, reads
bounded and credential masking on export. See `docs/ops/runtime-diagnostics.md`.

## Verified signal and scheduled job history

Catalogue imports do not imply online status. Channel probes separate engine ID
lookup (`network_status`) from media delivery (`is_online`); require identified A/V
packets before claiming signal. Keep timeout/engine errors distinct from explicit
ID-not-found responses. See `docs/ops/stream-check-pid.md`.

Scheduled job launch times and outcomes persist in `scheduled_task_states`; restore
after schema upgrade off the event loop and mark unfinished runs interrupted. Keep
scalar results valid in the status API. See `docs/ops/scheduled-job-history.md`.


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

## Live TV and settings navigation

Live TV embeds the existing HLS player alongside one scrollable browse list (TV
channels, Streams or Events). Filtering or switching the list mode does not
release playback; changing the channel or Stop watching releases the current
viewer. Other pages retain the player dialog. Navigation uses Watch, Recordings, Events, Channels, Connections, Settings and
System, with WARP always discoverable. Settings uses deep-linkable
`?tab=playback|automation|links|access|network` sections; public address belongs to
Connections. PID/AppID belong to Stream links, not Automation.


## TV channel inventory and playlist formats

TV Channels combines catalogue-wide filters before sorting and pagination. Number
and Favorite have dedicated controls in the table and phone cards; number changes
save on Enter/blur and blank clears the number. Keep remaining row actions intact.
Playlist shows the selected stream format and expands the shared
`StreamLinkFormatsSection` inline, preserving playlist options. The TV dashboard's
Playlist button opens `components/playlist/PlaylistDialog`, which composes the same
`usePlaylistLink` hook, `PlaylistOptionsForm`, `PlaylistLinkPanel` and formats
editor as the page (link first, then options); never fork the option logic.
Playlist group filters are repeated query parameters (`include_groups=` per group);
`split_groups` splits a value on commas only when it is not itself a known group.
Settings retains its Stream links entry because formats also affect copied links
and supported remote-player actions. Do not fork the format editor or duplicate
its API logic.

TV Channels keeps Search, Category, Status and Favorite filters visible; other
filters live under Advanced filters with an active count. Reorder channels shows
the complete catalogue, supports drag handles and keyboard/arrow controls, and
previews consecutive numbers. Save order uses `POST /api/v1/tv-channels/reorder`
with the complete desired IDs and original order; the backend commits all numbers
atomically and rejects stale/incomplete inventories. Cancel leaves stored numbers
unchanged. Number edits remain available outside reorder mode.
Above 100 channels, reorder renders a measured virtual window while retaining the
complete draft and original order. Keep stable channel keys, focused/dragged rows,
full names and list positions. Home/End/Page Up/Page Down move focus; arrows reorder.


Engines are optional. Settings → Automation stores external checker selection via
`/api/v1/config/check-engine`; disabled dedicated checks use the saved playback
URL, and with neither URL probes are skipped without changing channel results.
A configured dedicated checker never falls back on failure. Bundled checker
configuration remains supervisor-owned and read-only in Settings. New scraper-only
installs default to an empty playback URL; existing saved endpoints are preserved.

GitHub Pages serves `main` at `/docs` (repository settings verified 2026-09-15).
Jenkins must not publish Pages or Docker Hub descriptions. Prepare the standalone
helper with `bash scripts/ci/prepare_pages.sh` and commit `docs/recipes/` alongside
its source changes; full CI checks the built payload for drift. The manual release
job mirrors `wiki/` only after successful, non-dry-run latest promotion, using
`github-publish`. Docker Hub text in `docs/dockerhub/` is copied to the page manually.


Scheduled maintenance jobs share a FIFO queue; due jobs show Waiting and run-now
requests do not duplicate running/waiting jobs. Settings → Automation stores
optional start times/timezone in `schedule_anchors`, preserving existing intervals.
Stream-check results distinguish online/offline/skipped/errors; never label the
exception count as offline. See `docs/ops/scheduled-job-history.md` for clock/DST
semantics, queue scope and database recovery behavior.

## Release version protection

The manual release reads `version.txt`. Phase 1 refuses an existing base version
or versioned flavor image unless `FORCE_VERSION_OVERWRITE=true` is explicitly
selected in Jenkins (CLI: `FORCE_VERSION_OVERWRITE=1`). Registry lookup failures
always block. Checks run before preflight, after login, and before tag assignment;
the FIFO Jenkins lock serializes local publishers, but external publishers must
not race the same version. Channel tags and canary `:latest` promotion remain
separate. Both `PUBLISH_LATEST` and the force option reach dry runs. After successful non-dry-run latest promotion, Jenkins publishes the Git tag
and GitHub release from the promoted image’s commit and canonical Markdown.
Never overwrite mismatched tags/releases. See `docs/ops/jenkins-ci.md`.

## Pipeline artifact retention

Keep develop gate reports/logs once in `.ci-develop-artifacts/`, the aggregate
architecture report, and channel/release metadata. Per-flavor dry-run JSON plans
are temporary validator inputs; per-platform publication option JSONs are no
longer generated. Release dry runs retain one explicitly marked preflight summary.
Clear prior reports before stages, preserve failure diagnostics, and retain manual
full-profile hardware evidence. See `docs/ops/jenkins-ci.md`.

## Engine cache retention

Bundled playback/checker engines use native 64 MiB RAM live caching; other-content
disk-cache limits are 512/256 MiB respectively, not total filesystem/RAM quotas.
The supervisor reclaims default cache files before launch/recovery and after UI
Stop, only after terminating the prior process group. Preserve identity/state,
symlinks, open/mapped files, private per-container cache ownership, and fail-closed
process inspection. Never run this stopped-engine cleanup against a live engine.
Custom cache paths and external engines are not swept. See
`wiki/Docker.md#engine-cache-retention`.

Release phase-1 validation (including dry runs) uses the same prepared runner and
full application gate as develop via `scripts/ci/run_release_validation.sh`. Keep
Python/Node dependencies ready before backend tests, validation isolated from
Docker/credentials, and reports in `.ci-release-artifacts/`. Docker smokes run
later on the trusted host with an explicitly prepared backend virtualenv.

## Documentation and CI scope

Keep the root README focused on the project, features, and guide links. User setup,
configuration and contributor instructions live in `wiki/`; Docker Hub overview
text lives in `docs/dockerhub/`. PR change selection and lightweight validators
come from the trusted target ref. Missing baselines and unknown paths keep full
validation; develop uses the last successful commit, never just HEAD's parent.
Manual releases always keep their full gate. See `docs/ops/jenkins-ci.md` for the
path table, fork boundary, metadata publishing and credential requirements.


## User-defined extraction recipes

Sources may persist a versioned `extraction_recipe`; null retains automatic
extraction. The installed and Pages helpers share `frontend/src/recipes/` and a
fixture-tested catalogue. The public helper never connects to an installation.
Preview/fetch endpoints write no source or channel data; production regex runs in
a bounded disposable worker. Preserve pairing within records, pinned fetch
destinations, sandboxed HTML previews and existing channels on recipe errors.
Prepare and commit the standalone helper under docs/recipes before release.
See `docs/dev/extraction-recipes.md` and `wiki/Extraction-Recipes.md`.

## Source fetches and EPG responsibilities

Use `app/utils/outbound_http.py` for user-supplied source fetches, including nested
M3U and iframe URLs. It pins validated DNS answers, guards redirects and preserves
TLS/Host identity without inheriting environment proxies. Keep private-source
defaults and configured gateway exemptions; metadata addresses are always denied.
`EPGService` remains the public interface over `epg_sources`, `epg_xmltv`,
`epg_channels` and `epg_export`; they share its session and method surface.


Stream checks store one nullable `stream_stats` observation (peers, engine
Kbytes/sec download/upload rates and UTC timestamp). Keep it separate from encoded
media bitrate and verified signal. Replace samples atomically, preserve zero vs
unknown, and retain original observation times on skips or missing measurements.
Manual, bulk and scheduled checks share the bounded sampler and existing queue.
See `wiki/Stream-Statistics.md`.


System status storage uses a DB-independent, authenticated `/api/v1/system/storage`
report. Discover container mount destinations without exposing mount sources or
using the Docker socket. Keep scans cached, isolated, bounded, symlink-safe and
off the event loop; partial/unknown sizes must not be shown as complete or zero.
Free space belongs to a filesystem, not each directory. See `wiki/Storage.md`.
Preview upload admission and byte/deadline limits precede JSON parsing. Keep
32 MiB source support separate from the bounded browser rendering budget; heavy
sources retain raw/manual-field workflows and installed extraction tests.

## ARM engine startup and DNS ownership

Pinned OCI engine payloads must enter through `aceserve.main()`; direct
`Core.run()` skips distribution initialization and can return `mod_detected`
while health checks pass. The preserved `main.py.oci-orig` selects the OCI path;
legacy APKs retain Core. Keep persistent homes, per-install identity and process
supervision intact. Playback/checker processes share `/dev/socket/dnsproxyd` via
`bionic_dns.py`: hold its file lock throughout the listener lifetime, never delete
the lock file, and let the surviving engine take over after owner exit. Never
start competing upstream listeners that can unlink each other's socket. See
`docs/ops/arm64-mod-detected.md` for live-test scope and remaining network limits.

OCI installs build a DNS-only `libnetd_client.so` against the matching bionic
libc so native lookups reach that socket. Preserve the bounded native protocol
listener, requested ports/families/socket types and local hosts aliases; never
link glibc or install Android fwmark routing hooks. Validate with actual bionic
libc calls, not only Python's overridden resolver. ARMv7 remains experimental.

WARP auto-connect (`WARP_ENABLE_NAT=true`) must wait for JSON status Connected,
not merely a successful CLI call, before engines start. The ARM resolver follows
container nameserver changes and retains the last valid configuration during a
partial rewrite. Keep WARP opt-in; direct-route lookup failures must not trigger
automatic routing changes. See `docs/ops/arm64-mod-detected.md`.

## Reviewed guide setup

EPG Matching defaults to a read-only preview with explicit row selection. Apply
rechecks the complete source scope and rejects changed `expected_previews` before
writing. Preserve assignments and source-qualified guide identity; ambiguous
matches are never chosen by row ID. Settings → Automation stores opt-in
`epg_matching` (off by default); successful scrapes/EPG refreshes apply only
unambiguous exact matches off the event loop after ingestion commits. Keep its
last result visible and failures independent of ingestion. Playlists and XMLTV
share collision-safe IDs and validated token propagation for guide discovery.
See `docs/ops/guide-matching.md`.

## CI runner reuse and retention

PR, develop and release share `build_pr_runner.sh` and `docker_lifecycle.py`.
Runner identity includes committed dependency inputs, the pinned Dockerfile and
platform; never select a mutable legacy runner tag or execute fork policy on the
host. Keep the FIFO lock for the full run. Cleanup retains recent runners/warm
cache, escalates under disk pressure, protects explicit keeps and all container
references, and reports failures. Do not restore blanket unused-image pruning or
permanent keep labels. See `docs/ops/jenkins-ci.md` for retention and rollout.


## Pipeline responsibilities

The PR job uses an administrator-managed pipeline, never a branch's Jenkinsfile.
Fork and origin PRs use the same pinned protected-target orchestration and isolated
checks, which include the complete application suite whenever the dependency
runner can be built from protected inputs. Host work (proposed dependencies, image
builds) runs in a separate authorized job bound to exact head, base and target,
without publication: verified owner PRs are authorized automatically, other
authors need the owner's approval. Portable application changes build every
flavour on amd64 only; build, runtime and dependency inputs and release PRs build
every platform. For another author's portable-only change no host work runs
before merge: develop builds and tests every image before publishing. The
parent releases its Docker lock before waiting; each job holds the shared FIFO lock
for its complete Docker workload and cleanup. Only owner-merged protected develop
commits may publish floating tags; main releases remain manual. Pipeline definition,
credential/ACL and GitHub ruleset activation is required before inviting writers;
see `docs/ops/jenkins-collaborator-safety.md`. Buildx cleanup enumerates
`.Builder.Name`, deduplicated, never child-node `.Name`.

BuildKit numeric GC limits are bytes: convert the operator MiB settings before
writing `reservedSpace`/`maxUsedSpace`. Under pressure, reclaim unused old cache
without a size floor before recent cache or runners, and allow bounded time for
asynchronous Docker disk reclamation. Never reduce the required free-space gate.

Guide matching treats an imported stream ID as authoritative only if it resolves
in any imported guide, including disabled or out-of-scope sources. Unknown IDs
fall through to names without being overwritten; apply revalidates the complete
ID inventory. Keep indexed ID candidates, bounded name comparisons, ambiguity,
country/edition and assignment guards. Reviewed matching strips publisher text
after `-->`; automation still requires conservative agreement of every name.


Startup catch-up uses restored launch history: overdue interval guide/scrape jobs
start after five minutes, staggered five minutes; stream checks re-evaluate after
fifteen minutes. Explicit clock anchors and queued/running jobs are respected.
Failed/interrupted launches still count toward the normal interval. Cleanup is
not accelerated. See `docs/ops/scheduled-job-history.md`.

Catalogue status checks wait between probes while app-owned relay/web sessions
are active. Pause time is cumulative and capped at ten minutes before releasing
the maintenance queue. Partial results report deferred work and viewing/shutdown
reasons through history, System status and webhooks. External direct-engine players
are not detectable through these application registries.

Stream-check ordering gives never-checked streams priority, then oldest age
groups measured in saved check intervals. Favorites and TV assignments win
within an age group; they must not starve older loose streams across interrupted
passes. Keep the inventory query in ChannelRepository and ordering in the status
service. See `docs/ops/scheduled-job-history.md`.

Direct-engine JSON startup shares the caller's existing budget: TV relays pass
one deadline capped by per-source and remaining total limits; browser sessions
use their remaining `PLAYER_START_TIMEOUT_SECONDS`. Charge worker/source-lock
waiting to that deadline. Preserve source leases and collect late start replies
on cancellation before releasing clients/slots; disconnect linger remains
separate from immediate deadline cleanup. See `wiki/Media-Servers.md` and
`wiki/Web-Player.md`.

## Repository contribution governance

`.github/rulesets/` records intended live GitHub rules; merging JSON does not apply
it. Baseline main/develop rules block deletion and force pushes, without bypass.
Each branch has its own ruleset requiring PRs, resolved conversations and its
Jenkins-bound status (`PR Validation / develop`, `PR Validation / main`). The main
one has no bypass. The develop one lets Pipepito bypass it, including by direct
update (owner-selected 2026-11-12 for Update branch on release PRs); never extend
that to main or to another account. A separate one-approval rule allows
automatic exemption for Pipepito as the merging user (not by PR author).
Collaborators still need approval when merging.
Version tags are immutable. `.github/workflows/assign-pull-requests.yml` assigns
other authors' PRs to Pipepito using metadata only: never check out or execute
contributor code in `pull_request_target`. Issue forms and assignment activate
after reaching default branch main. See `docs/ops/repository-governance.md`.

Contribution-only CI recognizes direct issue-form YAML, ruleset JSON, and the
named assignment workflow. A private-policy metadata validator and integrity-locked
YAML parser read them as data; assignment behavior must match the trusted contract.
No application/image work runs for this scope. Unknown workflows, app/dependency
changes, metadata-validator changes and mode/symlink changes keep the full gate.
PR selectors cannot exempt their own changes; the policy must reach the target
branch first. See `docs/ops/jenkins-ci.md`.

## Gluetun forwarding and changelog

`ACESTREAM_GLUETUN_PORT_FILE` opts the bundled playback engine into shared-file
P2P port synchronization. Only its supervisor applies validated, debounced port
changes, preserving UI Stop and process-group cleanup. The checker keeps port
8622; custom commands/external engines are not managed. See `wiki/Gluetun.md`.
The `/changelog` page bundles version history; reading/dismissing its notice is
per browser. Edit `frontend/changelog/vX.Y.Z.md` alongside `version.txt` and run
`cd frontend && npm run changelog`; never hand-edit the generated data.
Never imply development notes establish stable publication. See
`docs/dev/gluetun-changelog-v2.2.md`.

Published stable update checks use the cached, authenticated system API; failures
remain quiet and the changelog stays offline. Announce each newer version once
per browser, with manual Docker/native instructions; never auto-update. Release
notes and promotion provenance are documented in `docs/ops/release-notes.md`.


Browser playback accepts imported `url:` IDs as well as AceStream IDs. Resolve
stored broadcaster links at session start; HTTP input uses a session-owned
loopback proxy over `outbound_http.source_session`. Rewrite every HLS resource,
including keys/maps/audio/subtitles; never hand upstream manifests or URLs directly to
FFmpeg. Preserve source headers, redirect/SSRF guards, bounded manifests and
resource inventories, shared audio/subtitle selection, startup budgets and cancellation
cleanup. HTTP sessions must not start/probe/stop AceStream or expose signed URLs.
See `wiki/Web-Player.md`.

Browser subtitle selection defaults to Off. Share sessions only for identical
channel/audio/subtitle choices; changing either track releases only that viewer.
Text subtitles use the same FFmpeg HLS clock as video. Normalize bounded HLS
WebVTT timestamp maps in the guarded input proxy; preserve `.vtt`/`.webvtt`
extensions and authenticate subtitle playlists/segments, including query-token
propagation for native HLS. Bitmap subtitle conversion is unsupported.

The isolated CI runner builds the same minimal FFmpeg from the runtime manifest
and build script; include both in trusted exports, cache keys and fork guards.
Keep Debian FFmpeg only as `FFMPEG_TEST_TOOL_PATH` for synthetic media fixtures.
See `docs/ops/jenkins-ci.md#ffmpeg-in-the-isolated-validation-runner`.


## W3U catalogues

Scraper → W3U catalogues (`/scraper?tab=w3u`; `/catalogues` redirects) keeps W3U hierarchy separate from TV assignments: import never assigns, but the explicit folder actions do (`POST /catalogues/{id}/folders/{entry_id}/tv-channel` for one folder's descendant streams with create/reassign options, `folder-matches/preview|apply` for a reviewed catalogue-wide pass, deepest folder first, atomic, 409 on vanished rows). Preview is read-only;
opaque expiring tokens and catalogue revisions protect save. Traverse only bounded
structured child documents through `outbound_http.source_session`; never execute
publisher scripts or treat arbitrary page/image URLs as media. Imports reuse the
channel repository and shared player. Preserve existing channel metadata and all
channels on partial refresh, deselection and catalogue removal. Scheduled refresh
is opt-in within the existing scrape queue. Public DTOs expose source hosts and
header names only. See `wiki/W3U-Catalogues.md` and `docs/dev/w3u-catalogues.md`;
W3U event imports use the shared reviewed EventImport contract; VOD and unsupported host resolvers remain separate.


## Sporting events foundation

`/events` stores schedules separately from channels. Use versioned `EventImport`
observations, stable source/external IDs, read-only previews and explicit selected
rows. Refresh preserves manual corrections and missing broadcasts; cross-source
association is explicit. Require source timezones, reject ambiguous/nonexistent
local times without an offset, and never infer live state or media signal from
clock/import. Event-only HTTP media uses the shared guarded player without TV
assignments or playlist export. Following is installation-wide; archive is
reversible until opt-in retention deletes eligible rows. W3U entries have an explicit reviewed event bridge; Telegram transport remains separate. Read-only EPG programme associations use both
participant names and bounded schedule times, preserve source/manual metadata, and
link TV channels only through unambiguous source-qualified guide assignments.
Source deletion removes refresh configuration while retaining imported events.
See `docs/dev/sporting-events.md` and `wiki/Sports-Events.md`.


Sporting-event URL sources accept reviewed version-1 schedules or bounded
SportsEvent JSON/HTML JSON-LD with stable IDs and explicit timezone/date rules.
Saved event sources refresh through `url_scraping`'s FIFO/catch-up. Existing sources stay reviewed-only; explicit automatic import adds new matching observations within the saved rolling window. Retention defaults off and runs during
existing daily cleanup, protects followed events and never deletes permanent
channels. Preserve source revisions, manual broadcaster mappings, archive clocks
and private guarded artwork fetching. See `docs/dev/sporting-events.md`.


Built-in event providers use guarded fixed WOSTI Spain/MARCA/OpenFootball adapters and
saved OR interests with a default 14-day source window. WOSTI has occurrence
snapshots, not stable fixture IDs: changed dates/times need review, never silent
reschedule merging. OpenFootball date-only fixtures keep kickoff unknown.
Broadcaster links prefer unambiguous TV matches over EPG; an unknown country on
either side is compatible when exactly one same-name candidate remains, while two
known and different countries never match. A manual link saved with "apply to all"
(the default) becomes a per-source broadcaster alias in `event_broadcaster_aliases`
(migration `20261103_1200`) that governs every event of that source and sweeps
older per-event entries; an event-only link wins over the alias, and the
`{"kind": "none"}` marker keeps the source broadcast for one event. Aliases are
managed under Events → Sources & retention → Broadcaster links. Links are not
media/signal evidence. New events require review unless the saved source explicitly enables automatic imports within its rolling window and interests. Preserve data outside filters.
Interest filters are chosen from lists, never typed: provider forms read the names
from `POST /api/v1/events/providers/interests` when a list is opened (a guarded
provider fetch that saves nothing and ignores the interests already chosen), and
agenda/dashboard filters use `GET /events/interests`. Only schedule URLs, whose
names are unknown until fetched, accept typed names. Keep saved selections listed.
See `docs/dev/sporting-events.md` and `wiki/Sports-Events.md`.


Combined catalogues/events use migration revision `20261023_1400`, preserving both
prior histories. Catalogue live imports require explicit confirmation; refresh
imports only previously reviewed entry identities. Explicit event/VOD types cannot
become permanent channels. Catalogue event preview reuses private snapshot inputs;
apply reserves both catalogue revision and source UUID. Never infer times from
folder names or automatically refresh W3U event schedules. See
`docs/dev/w3u-catalogues.md#combined-catalogue-and-event-integration`.


Collaborator-safe CI keeps administration with the owner; other Jenkins logins are
read-only. The approved PR job checks GitHub metadata using the discovery App in
agent-none controller stages before/after the host workload. Never move those
HTTP requests into a node/agent context or bind their token in shell code. Older
targets missing metadata validation or the reusable FFmpeg runner use the fixed
administrator-pinned policy bundle, with dependency comparisons against the
selected runner ref. See `docs/ops/jenkins-collaborator-safety.md`.

## Telegram account sources

Telegram uses one encrypted user-account session outside the DB/config/log tree,
with an independently mounted Fernet key and mandatory `TELEGRAM_ADMIN_TOKEN`.
All Telegram endpoints require this header credential and HTTPS or localhost;
never return/log API hashes, session strings, codes or passwords. Keep transports
separate from the bounded recipe worker and additive ingestion. Source cursor and
message observations commit with imports; never call URL snapshot deletion from
a message consumer. Preserve stable sender IDs, membership checks, bounded queues,
flood waits, session lease and retained-revision reconciliation. New sources default
to new messages only; pause retains progress. See `wiki/Telegram-Sources.md`.

Telegram migration `20261023_1500` follows catalogue/event revision `20261023_1400`.
Keep the W3U `20261022_1200` identity unchanged; Telegram must not reuse it.
See `wiki/Telegram-Sources.md#database-upgrades`.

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


Search result IDs are catalogue infohashes. Resolve selected Add/Play actions via
`POST /api/v1/search/{infohash}/resolve` and the playback engine's `get_content_id`
before saving or opening the shared player. Check broadcast keeps its infohash
probe. Resolution must not create channels or start engine sessions; failures
never fall back to saving/playing the infohash as a content ID. Existing entries
remain unchanged; see `wiki/Usage.md#search-and-manual-additions` for recovery.

## TV and system dashboards

The default `/` route combines the Live TV catalogue and Watch overview: app-owned playback, channel/stream
inventory, upcoming/followed events and time until the next content updates. System status at `/system` owns services, storage,
diagnostics and full job history. `/health` redirects to `/system`; `/dashboard` and
`/stats` redirect to `/`. Keep section failures independent and missing data unknown.
Playback summaries only read the shared streams query; never touch session heartbeats
or ownership. Event summaries use server-side `selection=dashboard` before pagination,
with six results over seven local calendar days. Display interests/timezone are
browser preferences; Following remains installation-wide. Reuse agenda rows and
`/events?event=<id>&zone=<timezone>` details; never import or play during dashboard
reads. See `docs/dev/dashboard-split.md`.

## Integration navigation

Connections groups the existing independent integration pages at
`/integrations/public-address`, `/integrations/web-player`,
`/integrations/remote-players`, `/integrations/media-servers` and
`/integrations/telegram`. The old `/integrations` URL redirects to Public address.
Keep tuner settings with Media servers, WARP under System, and contextual links
pointing directly to the relevant setup. Each page mounts only its own section;
shared query keys and page-scoped feedback preserve existing operations.


## First-run runtime configuration

`runtime-config.json` version 1 lives beside the SQLite database. Only reviewed
`backend/app/config/runtime-options.json` data options migrate from environment on
first creation and for missing keys on upgrade; existing keys always win. Internal
service listeners, connections, buffering and timezone can be saved in setup. Keep
commands, paths, published port mappings, image facts and credentials in deployment configuration. A modal wizard opens after
a missing file is seeded from deployment values, even when the database exists,
until setup is saved. Users can postpone it and reopen it at `/setup` from Settings;
writes are authenticated, validated, revision-checked and atomic. Changes
require restart; Docker health checks read the applied boot snapshot. Preserve
existing database preferences and legacy v1 `config.json`. Fresh databases contain
no source URLs/streams. Live E2E tests require an explicit authorized scenario;
never restore a default third-party catalogue. See
`docs/dev/runtime-configuration-audit.md` and `wiki/Configuration.md#first-run-setup`.

## Import exclusions and saved searches

Scraper tabs are `?tab=sources|searches|exclusions`; old links default to Sources.
Exclusions gate permanent channel imports before assignment/upsert, not playback or
existing-channel editing. Keep raw scrape IDs separate from admitted IDs and protect
excluded existing rows from pruning. Rule mutations and final import apply share
the policy singleton DB write claim; previews never mutate inventory. Manual Add's
explicit `allow_excluded` override must never propagate to automatic imports.

Search imports resolve infohashes server-side and preserve existing metadata.
Saved searches default paused, save configuration only, import additively and retain
separate memberships. Query/category edits pause refresh. Target reservations use
the shared maintenance FIFO at enqueue time, including scheduled `url_scraping`
snapshots; never acquire the FIFO again inside that job. Workers own sessions and
recheck definition/policy/run ownership before apply. Restart interrupts orphaned
runs. Keep bounds, preview tokens, truthful partial outcomes and starvation-safe
oldest-attempt ordering. See `docs/dev/import-exclusions-and-saved-searches.md`.


## Source removal

`DELETE /api/v1/scrapers/urls/{id}?delete_streams=true` removes a scraper source
together with every stream whose `source_url` is the stored or normalized spelling,
including streams linked to TV channels (TV channels themselves are never deleted),
in one transaction; the Scraper delete dialog defaults that checkbox to on. The URL
list carries `assigned_count` beside `channels_found`. `GET /scrapers/orphaned-sources`
lists streams whose source URL is no longer configured, excluding `catalogue:`,
`telegram-source:`, `saved-search:` and manual rows; `POST
/scrapers/orphaned-sources/cleanup` deletes the ticked ones and rejects configured
URLs. Scrape-time pruning of configured sources is unchanged.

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

Live TV exposes the seven-day guide inline without starting playback. Programme
recording uses the selected guide snapshot and exact instants by default; time
adjustments are optional. Require an active assigned TV channel with an enabled
stream for recording admission. See `wiki/Recordings.md`.


Regional guide URLs opt into bounded TV Rioja/Sincroguía HTML conversion. Keep
current-week weekday interpretation, Madrid DST rejection, all-or-nothing fetches
and source-qualified identities. Event XMLTV overlays require preview/apply with
revision/fingerprint checks and an explicit end; preserve original EPG rows and
recording IDs. Changed schedule/target identities suspend overlays. Football
competition choices narrow upstream URLs before fetching; saved 5–300s source
timeouts apply to preview and refresh, with pass admission checked between sources.
See `docs/dev/regional-guides-and-overlays.md`.

## Named import sources

Scraper sources accept an optional friendly name. Built-in broadcaster choices
come from the installed adapter registry through `/api/v1/scrapers/providers`;
`broadcaster` is a validated source type, and saving never starts an import.
Acestream Channels filters source identity before counting/pagination. W3U source
filters include reviewed shared imports without replacing their original owners
or exposing private catalogue media URLs. See `wiki/Usage.md`.


Setup defaults to adding channel sources and an optional programme guide. Sources and guides save as added; Finish setup only marks onboarding complete. Runtime controls live under Connection settings (advanced), preserving imported deployment values and file precedence. EPG dobleM is an explicit shared guide preset; preview and selected matching reuse the reviewed guide workflow.

# Self-hosted code-quality feedback

See `docs/ops/code-quality.md` for optional Git hooks and coverage reporting.
`CI_COVERAGE_DIR` enables separate backend/frontend reports in the existing full
suite. Jenkins gates and scanner policy remain in the private infrastructure repo.

## Accounts and Cast receivers

First-run account setup and Settings → Access manage optional accounts without
new Docker bootstrap credentials. Preserve the independently migrated access store
and fail-closed marker across catalogue restore/recovery. Management is default-deny
across aliases and ASGI prefixes; viewer-control, media, IPTV and administrative
credentials have separate scopes. Accounts support HTTPS and private-IP HTTP on a home network, including private Docker NAT connections. A public Cast trust entry never permits public HTTP accounts. TV casting has its own page under Connections. Without accounts it follows app access unless `CAST_REQUIRE_HOME_NETWORK=true`, an environment-only flag kept out of `runtime-options.json` and never exposed in the UI; `cast/capabilities` reports the effective rule as `home_check`. When accounts are enabled, require casting permission and the home check. Remote control
always requires an account and explicit opt-in; preserve local-browser ownership,
bounded discovery and scoped proxy trust. The `auto` proxy default recognizes
Docker bridge peers while excluding gateways; preserve explicit saved overrides.
Known unicast receivers are rechecked during device-list reads so reachable TVs
survive their inventory TTL. Stop only owned
receiver media; bounded compatibility conversion yields to recording capture.
See `docs/ops/access-and-casting.md` and `wiki/Accounts-and-Casting.md`.


Private server IP URLs reached over private connections support local HTTP and
casting directly, including Docker NAT gateways. Do not require browser pairing,
console codes or approval cookies. Preserve account permissions, public-address
restrictions and separate IPTV/proxy trust. Use the private server IPv4 /24 for
bounded automatic TV discovery when the inventory is empty, including after restart.

## WARP management

WARP startup uses a per-boot coordinator under `SUPERVISOR_RUN_DIR`. Configuration
retries within a 600-second monotonic budget, then the authenticated startup Retry
opens a new window. Keep daemon supervision alive, serialize configuration across
daemon generations, and let only the entrypoint release sidecars once. Block app
startup until that release; WARP failures never enable database recovery. Clock
warnings compare server/browser UTC as advisory only; never set host time or
bypass TLS. See `docs/ops/startup-recovery.md`.

The WARP kill switch (`WARP_KILL_SWITCH`, default on) applies to automatic full
tunneling only. Cloudflare's own firewall blocks direct traffic while `warp-svc`
runs; `backend/warp_guard.py` covers the periods without it (before the first
launch, after any daemon exit, during shutdown) with the private nftables table
`inet scraper_warp_guard`. The daemon is exempt by group ID, never by mark or by
Cloudflare address: it does not mark its packets until the tunnel is up. Keep the
block self-expiring and remove the table on shutdown, so a killed container cannot
cut off a host or shared network namespace. Arm before stopping the daemon; only
the coordinator stands the guard down, for a configured current daemon generation.
The WARP supervisor relaunches after exit 0 as well (issue #329). Reconnect is a
request the coordinator carries out behind the block; the app must not disconnect
for it or hold the block on a timer. Report blocking from nftables, not from
startup state. A host that cannot install the guard at startup runs WARP without
it and says so on the WARP page; never turn that into a startup failure. Explicit
Disconnect remains the operator's choice. Change the rules only with the
real-kernel check in `backend/tests/docker/test_warp_guard_kernel.py`.

WARP exclusions are app-managed through `GET/PUT /api/v1/warp/exclusions` and
`backend/warp_exclusions.py`, shared with `warp-setup.sh`. Persist desired and
previously managed hosts beside the database; retain pending removals after partial
failures, reject stale edits, preserve unrelated CLI exclusions, and verify the
active exclude-mode list before claiming success. Saved empty lists override
`WARP_EXCLUDE_HOSTS`; the environment bootstraps only before a saved file exists.
Startup/recovery reapplies saved exclusions and rechecks the auto-connect barrier.
Use bounded argv-only commands off the event loop. Startup controls on the WARP
page use the existing runtime-config API and require a container restart. See
`wiki/Docker.md#managing-warp-from-the-app`.

## Per-source playback history

The tuner relay reports each attempt's outcome through
`tuner_playback_service.record_outcome()`; `stream_history` writes one
`stream_attempts` row per attempt on a background thread (never on the playback
path; a failing write loses only that row). `relay_stream_ids()` ranks within
each freshness group by decayed playback history with the list's online share
as prior, and demotes, never drops, sources unseen by any list for 14 days,
with clearly bad recent history, or from mostly offline lists without own
history. Saved preferences stay first; engine outages do not count against a
source. Migration `20261102_1200` follows `20261103_1200`. The opt-in tuner
setting `hide_unusable` (off by default; playlist URLs may override it) leaves
out discarded sources (5 failed checks in a row and 7 days without working;
lists do not count) and clearly bad ones; discarded sources are tried last by the
relay, rechecked last, weekly, and return when they work. A viewing of 120 s or more (`ok`, `ended`, `stall`) counts as the source working; one the source cut also counts as one failed check (`source_health.record_viewing`). See `docs/ops/stream-history.md`.


## Live TV availability and offline retention

Live TV defaults to online enabled streams and refreshes its catalogue every
30 seconds without remounting the selected TV player. Hiding does not alter probe
scope or stored activity. Similar TV-name hints are explicit review only; exact
identity matching used by automation remains unchanged. Manual/Search Add and Link
must commit import and association together and preserve conflicting assignments.
Offline cleanup is opt-in, FIFO-scheduled and bounded to 500 streams (HTTP included)
per run. It deletes only sources `source_health.removable` accepts (discarded,
with a failure streak `offline_days` old, HTTP included; one streak,
`failing_since`), requires a real check within 24 hours (a timeout protects), preserves linked streams by
default and defers while viewing/recording. See `wiki/Usage.md#remove-long-offline-streams`.


## Shared EPG channel inventory

EPG channels with the same exact XMLTV ID and case/whitespace-normalized name share one logical identity (`epg_channel_identities`). Preserve accents and regional/quality suffixes. Source memberships retain their existing IDs, programmes, rules and TV/recording links. Inventory pagination counts logical channels; details expose every source and show a chosen source schedule. Never mix or overwrite another source's programmes during refresh/deletion. See `docs/ops/epg-channel-inventory.md`.
