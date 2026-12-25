# Codex repository guide

## Accounts and Cast receivers

First-run account setup and later activation live in Settings → Access; no new
Docker bootstrap credentials are required. Keep the independent migrated access
store and fail-closed marker outside catalogue exports/recovery. Default-deny
management applies to all API aliases and ASGI prefixes. Viewer/media capabilities,
IPTV credentials and administrative headers are separate. Accounts support HTTPS and private-IP HTTP on a home network, including private Docker NAT connections. A public Cast trust entry never permits public HTTP accounts. TV casting has its own page under Connections and works without accounts for verified
home clients. With accounts enabled, require casting permission. Remote control
always requires an account and explicit opt-in. Keep automatic discovery bounded,
proxy trust scoped (`auto` detects Docker bridge peers but excludes gateways), and local-browser ownership separate from accounts. Preserve explicit saved proxy overrides. Receiver cleanup must verify exact media ownership; original
video is the default and optional bounded H.264 conversion yields to recording.
See `docs/ops/access-and-casting.md` and `wiki/Accounts-and-Casting.md`.

Private server IP URLs reached over private connections support local HTTP and
casting directly, including Docker NAT gateways. Do not require browser pairing,
console codes or approval cookies. Preserve account permissions, public-address
restrictions and separate IPTV/proxy trust. Use the private server IPv4 /24 for
bounded automatic TV discovery when the inventory is empty, including after restart.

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


This is the repository-wide instruction file for Codex. More specific guidance is
layered in `backend/AGENTS.md`, `frontend/AGENTS.md`, and `e2e/AGENTS.md`; Codex
loads the applicable file when working below those directories.

## Start here

- The active integration branch is `develop`; `main` is the release branch.
- Release PR #207 (`develop` -> `main`, v2.2.0) is merged, verified
  2026-11-08. PR #162 is also historical. This branch selects v2.3.0;
  selecting a version does not establish stable publication.
- Treat live PR and CI state as volatile. Before reporting it, run
  `gh pr view 207 --json state,mergeable,mergeStateStatus,statusCheckRollup,updatedAt,url`
  or inspect the PR in GitHub. Local validation is not proof of current CI status.
- `version.txt` records the selected release version (`v2.3.0` for this cycle),
  without a `-dev` suffix. Development images use only floating `develop*` tags;
  versioned tags and `latest` belong exclusively to the manual release from main.
- `backend/` and `frontend/` are the only canonical application roots. Do not
  restore the retired root Flask runtime, root `app/`, root `tests/`, `manage.py`,
  `run_dev.py`, or `wsgi.py`. The root `pyproject.toml` contains legacy package
  metadata and is not the runtime dependency source.
- Read `CLAUDE.md` for the most detailed project narrative. Use this file for
  Codex-specific operating rules and the layered files for implementation details.

## Project rules: Outpace integration

Working agreement for this Outpace-integration copy of the upstream repository.
These rules sit on top of the upstream guide above and apply to every change here.

- **Engine.** Outpace (Rust, 1.6.0, digest-pinned in the Dockerfile) is the active
  playback engine in the `acestream` slot: HTTP 6878, checker 6880, state
  `/var/lib/outpace` (+ `/var/lib/outpace-check`). The official C++ engine stays as
  the `scraper-acestream` flavor for rollback/comparison, but must not run while
  Outpace is active: 0 resources (no process, RAM or active state). One engine at a
  time; never start both. Do not bump Outpace's version or digest without
  revalidating the API contract (Outpace's Ace compat-matrix).
- **Version.** Outpace 1.6.0 (released 2026-12-24) is the pinned version in the
  Dockerfile: `ghcr.io/outpace-stream/outpace-engine:1.6.0` with digest
  `sha256:a5ba3ed731a757efcdd5a8cb1a069a3e617b6569ba616f200f682e9b05ab63d0`.
  PR #368 was validated against 1.5.1, so revalidate the bump (tier `images`,
  live journey, channel checks) before deploying; keep 1.5.1 for rollback.
  1.6.0-specific caveats: `OUTPACE_SKIP_REPEATS` is on by default (watch the
  `downloaded` counters used by SustainedGrowth), the settings API has no
  authentication (safe only while the engine binds loopback), and
  `/var/lib/outpace/outpace.toml` is read at startup when present.
- **Player.** The web player consumes Outpace's native HLS
  (`/streams/ace/<id>.m3u8`), not the ffmpeg remux. ffmpeg/ffprobe remain in the
  image only for recordings (DVR), `probe_media` (bitrate) and tuner experimental
  transcoding — never for the player.
- **Acexy.** Off by default (`use_acexy=false`): Outpace covers `/ace/getstream`,
  multi-session and native HLS. Kept working in flavors that include it (rollback),
  but not configured or tested by default.
- **Configuration.** `ace_engine_url` defaults to `http://127.0.0.1:6878` (seeded by the settings migration).
  `ACESTREAM_BIND_ALL=false` in `scraper-outpace`; set `true` only when publishing
  6878 outside the container. The `scraper-outpace` image sets
  `ENABLE_ACESTREAM_ENGINE=true`, but docker-compose overrides it with `false` — set
  `true` (or drop the line) when deploying that flavor.
- **Flow.** Work on upstream (`Pipepito/acestream-scraper`, branch `develop`);
  feature PRs target `develop`. Nothing is deployed until everything is clear:
  decisions closed, plan validated, no surprises on the VPS. See `PLAN.md`.

## Repository map

- `backend/`: FastAPI, Pydantic v2, SQLAlchemy 2.x, Alembic, APScheduler, pytest.
- `frontend/`: React 18, TypeScript, Vite, MUI v5, React Query v5, Jest/RTL.
- `e2e/`: Playwright/Firefox journeys against the built SPA and real sidecars.
- `Dockerfile`, `docker/`, `entrypoint.sh`: multi-flavor, multi-architecture image.
- the private PR pipeline: administrator-managed isolated PR validation.
- the private authorized-validation pipeline: host image validation for an exact authorized revision.
- the private develop pipeline: trusted `develop` validation and automatic channel image publish.
- the private release pipeline: manual release job, allowed from `main` only.
- `scripts/ci/`: required checks, Docker builds, publishing, and CI helpers.
- `docs/ops/jenkins-ci.md`: authoritative Jenkins and release runbook.
- `docs/migration/development-progress.md`: live migration status.
- `.planning/codebase/`: generated codebase map useful for orientation, not a
  substitute for checking the implementation.

## Working agreements

- Inspect the working tree first. Preserve user changes and unrelated edits.
- Prefer existing patterns and the narrowest change that completes the request.
- Keep the frontend TypeScript-only. Do not add `.js` or `.jsx` application files.
- Keep API endpoint modules thin; business logic belongs in services and DB-only
  access belongs in repositories.
- Use timezone-aware datetimes. Do not introduce `datetime.utcnow()`.
- Do not use `Base.metadata.create_all()` as a production migration strategy.
  Schema changes require an Alembic revision and migration-path tests.
- If an API contract changes, update Pydantic schemas, regenerate
  `frontend/src/types/api-generated.ts`, update services/tests, and verify drift.
- If ports, environment options, or image flavors change, update
  `docs/builder/runtime-options.json` and run the command-builder contract check.
- Changes to sidecar installation/runtime behavior must consider image flavor,
  CPU architecture, supervisor behavior, health probes, and Docker documentation.
- AceStream uses persistent foreground process supervision on every platform:
  retry all exits indefinitely; only UI Stop pauses recovery until Start/Restart
  or container restart. Preserve the supervisor command mailbox, process-group
  cleanup and intentional-stop healthcheck handling. Custom engine commands must
  stay in the foreground. Other sidecars retain their existing fast-exit budget.
- ARM64 and ARMv7 AceStream builds use the matching platform variants from the
  digest-pinned `jopsis/acestream:v3.2.17-fix` OCI image. ARMv7 remains
  experimental until its engine is runtime-tested on real ARMv7 hardware.
- User-facing UI copy is plain, concise, and operational. Preserve both themes,
  responsive behavior, keyboard access, reduced motion, and non-color status cues.
- Do not commit generated/runtime data such as local SQLite databases, E2E stack
  state, Playwright reports, logs, caches, or secrets.

## Verification

Self-hosted quality reporting and optional local hooks are documented in
`docs/ops/code-quality.md`. Use `CI_COVERAGE_DIR` with the full application suite
to collect backend/frontend reports without repeating tests. Private infrastructure
policy, not proposed application configuration, controls Jenkins gates.

Use focused checks while iterating; the completion validation tier below always
applies before reporting a task complete.

- Routine project-local tests and dependency setup in `backend/venv` or the
  project's `node_modules` are authorized without separate conversational
  confirmation. Prefer cached dependencies on unreliable connections. Respect
  mandatory sandbox controls; this does not authorize global installs or releases.
- Keep validation warning-free. Backend pytest treats warnings as errors,
  including dependency deprecations and SQLAlchemy warnings. Fix the deprecated
  API, dependency or resource lifecycle; do not add global warning ignores,
  disable warnings, or suppress console output to make checks pass.
- Tests deliberately exercising a warning must assert its category and message
  locally with `pytest.warns`. Intentional operator compatibility notices (such
  as the retained legacy environment aliases) remain visible.
- When changing dependencies, verify the resolved versions used in CI, run the
  full gate and retain the warning summary. A cached older local environment is
  not evidence that current CI dependencies are warning-free.

Quick cross-stack gate from the repository root:

```bash
bash scripts/ci/run_v2_test_suite.sh --profile quick
bash scripts/ci/assert_no_legacy_paths.sh --strict
```

Useful focused checks:

```bash
PYTHONPATH=backend backend/venv/bin/pytest -q backend/tests/path/to/test_file.py
cd frontend && npm test -- --runInBand path/to/Test.test.tsx
cd frontend && npm run typecheck && npm run lint -- --max-warnings=0
cd frontend && npm run build:backend
cd e2e && npm run typecheck
python3 scripts/ci/validate_docker_manifest_metadata.py
bash scripts/ci/validate_command_builder.sh
```

What task completion requires depends on what the change touches. See the
completion validation tiers below and `e2e/AGENTS.md`.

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

## Branch and release policy

- Feature and hotfix PRs target `develop`.
- Only `develop` may open a PR into `main`; the private PR pipeline enforces this.
- `develop` requires the `PR Validation / develop` status and `main` requires
  `PR Validation / main`; both disallow direct pushes, force-pushes, and deletion.
- A validated trusted `develop` job publishes only floating `:develop*` tags.
  It must never publish `:latest` or version tags.
- Releases are manual through `acestream-scraper-release` on `main`. Publishing
  version tags and promoting `:latest` are separate, deliberate phases.
- Never trigger a release, publish images, promote tags, merge the release PR,
  change branch protection, or mutate Jenkins configuration unless the user has
  explicitly authorized that action.
- Before a release, follow the current checklist in `docs/ops/jenkins-ci.md` and
  `docs/release/v2.2-release-readiness.md`; do not rely on an old PR body.

## Jenkins and infrastructure

- Jenkins is the sole repository validation and release system. GitHub Actions
  application workflows were retired. The PR-assignment workflow only changes
  metadata; GitHub-managed Pages hosting is not the application CI gate.
- The local, git-ignored `infra-details.md` contains the current controller URL,
  operator identity/token, build-agent address, and job names. See
  `docs/ops/codex-infrastructure-access.md` before using it.
- Treat every value in `infra-details.md` as sensitive even if it looks harmless.
  Never quote the file in output, copy values into tracked docs, logs, commands
  likely to be recorded, issue/PR text, screenshots, or test fixtures.
- Infrastructure inspection is read-only by default. Triggering/cancelling jobs,
  replaying builds, changing Jenkins jobs/credentials/nodes, or publishing artifacts
  is an external mutation and needs explicit user authorization.
- PR, trusted `develop`, and release pipelines share the FIFO
  `acestream-scraper-nuc-docker` lock for their full run. Acquire it in the enclosing stage options before allocating an agent, and keep workspace cleanup inside that stage. Although `dorat-nuc-ci`
  has four executors, only one of these Docker/BuildKit workloads may run at once;
  later builds wait and must not abort or prune resources from the lock holder.
- The multibranch PR job and the authorized image job must live outside the
  trusted publication folder. Neither may inherit publication credentials. Both
  forks and internal branches use administrator-managed definitions; protected
  target commits supply host helpers. Automatic contributor execution, including
  the complete application suite, stays in restricted offline containers with no
  Docker socket or credentials. Proposed dependencies and image builds require
  authorization of an immutable head/base/target first: automatic for verified
  owner PRs, owner approval for every other author.
  See `docs/ops/jenkins-collaborator-safety.md` for mandatory live activation.
- When Jenkins and GitHub disagree, distinguish the Jenkins build result from the
  GitHub commit status and record the commit SHA each result belongs to.

## Code review rules

- Flag any reintroduction of legacy root runtime paths as release-blocking.
- Flag schema/model drift without an Alembic revision or upgrade-path test.
- Flag API changes without generated-client and frontend service/test updates.
- Flag SSRF regressions in scraper/EPG URL handling or accidental weakening of
  optional API-token enforcement.
- Flag secrets, local infrastructure coordinates, or credentials in tracked files.
- Flag release/channel logic that could publish `:latest`, a version tag, or Docker
  credentials from an unvalidated/non-release context.
- Flag blocking I/O added to async request paths or unbounded work moved into app
  startup. The deferred v1 EPG migration must remain resumable and non-blocking.
- Flag platform assumptions that silently drop amd64, arm64, or arm/v7 behavior.

## Documentation expectations

- Update the nearest durable document when behavior, commands, deployment, or
  operator procedure changes.
- Keep `CLAUDE.md` and the applicable `AGENTS.md` aligned when changing a core
  workflow that both agents need to know.
- Do not turn dated CI status into timeless documentation. Label snapshots with a
  date and commit, and include the command/source future agents should recheck.

## Playback routing

TV relay startup limits are saved tuner settings (15 seconds per source and
45 seconds total by default; each accepts 5–180). Stall detection is 25 seconds.
Only client disconnects defer the final direct-engine stop by five seconds;
deadline failures stop immediately. Cancelled timer callbacks must verify they
still own the pending session before stopping anything. Retained sessions stop
exactly once when the final lease is released. Optional `per_source` playlists
retain filters, guide IDs and reverse-proxy prefixes. See `wiki/Media-Servers.md`.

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

## Runtime diagnostics

All image flavours inherit bounded console capture from `backend/capture_logs.py`
in the shared image layer. Capture scraper, each service and entrypoint output
in separate rotating logs. Prefix Docker console lines with their service tag;
keep local capture content unchanged. WARP TRACE/DEBUG/INFO records are console-filtered only;
retain all levels in `warp.log` and keep issues and lifecycle messages visible.
Preserve other Docker console output, child PIDs/exit codes,
process-group cleanup and intentional-stop behavior. The DB-independent
`GET /api/v1/system/diagnostics` endpoint exports bounded fixed-file tails with
credential masking and normal API-token enforcement, including during startup
failure. System status provides the download. See `docs/ops/runtime-diagnostics.md`.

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

Live TV embeds the existing HLS player alongside a scrollable catalogue. Filtering
does not release playback; changing the channel or Stop watching releases the
current viewer. Other pages retain the player dialog. Navigation uses Watch, Recordings, Events, Channels, Connections, Settings and
System, with WARP always discoverable. Settings uses deep-linkable
`?tab=playback|automation|links|access|network` sections; public address belongs to
Connections. PID/AppID belong to Stream links, not Automation.


## TV channel inventory and playlist formats

TV Channels combines catalogue-wide filters before sorting and pagination. Number
and Favorite have dedicated controls in the table and phone cards; number changes
save on Enter/blur and blank clears the number. Keep remaining row actions intact.
Playlist shows the selected stream format and expands the shared
`StreamLinkFormatsSection` inline, preserving playlist options. Settings retains
its Stream links entry because formats also affect copied links and supported
remote-player actions. Do not fork the format editor or duplicate its API logic.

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

Bundled ZeroNet supports amd64 and arm64. Keep its downloaded sites and `.node/`
configuration/private state within `ZERONET_DATA_DIR`. Legacy `sites.json` and
`users.json` are copied into `.node/private` only when absent; never overwrite
migrated state or delete the originals during startup.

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

Keep README high-level; user/contributor guides live in `wiki/`, and the Docker
Hub overview source is `docs/dockerhub/`. `classify_changes.py` selects lightweight
documentation validation for known docs-only changes. PRs use private-policy
selection/validators; develop compares the last successful build. Missing or
rewritten baselines, symlinks/mode changes, and unknown paths require the full gate.
Develop validates documentation without publishing it. Wiki publication belongs
to release promotion; Pages serves main/docs and Docker Hub text is manual.
Keep manual releases fully validated and preserve the FIFO Docker lock and fork
isolation. See `docs/ops/jenkins-ci.md` for exact paths and retry behavior.


## User-defined extraction recipes

Sources may persist a versioned `extraction_recipe`; null retains automatic
extraction. The installed and Pages helpers share `frontend/src/recipes/` and a
fixture-tested catalogue. The public helper never connects to an installation.
Preview/fetch endpoints write no source or channel data; production regex runs in
a bounded disposable worker. Preserve pairing within records, pinned fetch
destinations, sandboxed HTML previews and existing channels on recipe errors.
Prepare and commit the standalone helper under docs/recipes before release.
See `docs/dev/extraction-recipes.md` and `wiki/Extraction-Recipes.md`.

## v2.1 configuration

v2.1 retains the six deprecated environment names through Settings, including
`.env` support and value-free warnings in logs/System status. Nonempty canonical names
win. Keep repository defaults on resolved Settings and preserve entrypoint alias
selection before bundled-service defaults. Removal (#155) is deferred by maintainer
decision. See `docs/release/v2.1-release-notes.md`.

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


Startup catch-up restores persisted launch history before scheduling overdue
interval guide/scrape work after a five-minute grace, staggered five minutes.
Stream checks re-evaluate eligibility after fifteen minutes. Preserve explicit
clock anchors, FIFO/run-now deduplication and launch-based retry semantics; never
bring destructive cleanup forward. See `docs/ops/scheduled-job-history.md`.

Catalogue status passes wait between probes for app-owned relay/web playback,
with a cumulative ten-minute pause budget and no DB transaction while waiting.
Budget expiry or shutdown reports deferred work and a stop reason, releases the
FIFO, and preserves truthful System status/webhook summaries. Direct external-engine
players are outside this registry-based guard.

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

`/catalogues` keeps W3U hierarchy separate from TV assignments. Preview is read-only;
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
Broadcaster links prefer unambiguous TV matches over EPG with conservative country
checks; manual regional choices override them and survive refresh. Links are not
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

Channel categories are stable, owned assignments; On now uses complete current
programme genres. Preserve ordered/language-tagged XMLTV categories, legacy scalar
compatibility, source-qualified logos and explicit stale-checked category review.
Manual clears remain protected; channel cards prefer saved/guide logos before
illustrations. See `docs/dev/tv-categories.md` and `wiki/TV-Categories.md`.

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
first creation; existing files win thereafter. Keep commands, paths, ports, image
facts and credentials in deployment configuration. A modal wizard opens after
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

## Setup configuration ownership

The setup wizard imports missing runtime-config.json keys once from deployment;
existing values (including false/empty) always win. Internal service listeners,
Acexy connection/buffering and timezone are file-owned. Published port mappings,
mount paths, devices, capabilities, commands and credentials remain deployment-owned.
Show automatic bundled playback/checker addresses separately from stored external
URLs and explain database overrides. A saved change needs a container restart;
health probes and service-only restarts retain the applied boot environment. See
`docs/dev/runtime-configuration-audit.md` and `wiki/Configuration.md#first-run-setup`.


Setup defaults to adding channel sources and an optional programme guide. Sources and guides save as added; Finish setup only marks onboarding complete. Runtime controls live under Connection settings (advanced), preserving imported deployment values and file precedence. EPG dobleM is an explicit shared guide preset; preview and selected matching reuse the reviewed guide workflow.


Security dependency builds use the pinned Kubo source and reviewed module locks
under `docker/ipfs`, with a fixed Go toolchain shared by Acexy. Keep source and
checksum identity together; never resolve latest modules during an image build.
WARP packages retain the official headless tools, runtime libraries and capability
settings, without the unused desktop GUI. Python packaging tools are build-only.
Run the production dependency smoke and rescan exact images after changes; see
`docker/ipfs/README.md` and `wiki/Docker.md#runtime-dependency-maintenance`.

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
the stale and clearly bad ones out of the lineup and M3U playlists, never for
a mostly offline list alone; discarded sources go last in the relay order. A viewing of 120 s or more
(`ok`, `ended`, `stall`) counts as the source working; one the source cut also counts as one failed check
(`source_health.record_viewing`). See `docs/ops/stream-history.md`.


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
