# Plan: integrar Outpace en acestream-scraper

Trabajo sobre upstream (`Pipepito/acestream-scraper`, rama `develop`). El PR #368
(merge `7c695c4`, 2026-12-20) integró Outpace 1.5.1 en los cinco sabores de la
imagen; este plan sube a **Outpace 1.6.0** (última versión, released 2026-12-24)
y describe cómo lo desplegamos y ajustamos para nuestro VPS de 4 GB.

Las reglas de trabajo de este proyecto están en `AGENTS.md` (sección "Project
rules: Outpace integration").

## Decisiones cerradas

1. **Upstream.** Trabajamos sobre `Pipepito/acestream-scraper`, rama `develop`.
   Los PRs de mejoras van a `develop`.
2. **Dos sabores.** Mantenemos `scraper-outpace` (activo) y `scraper-acestream`
   (rollback/comparación). Cuando Outpace está activo, `scraper-acestream` gasta
   0 recursos: no se arranca — ni proceso, ni RAM, ni estado activo.
3. **Sin Acexy.** `use_acexy=false` por defecto. Outpace cubre `/ace/getstream`,
   multi-sesión y HLS nativo, así que Acexy es redundante. Se mantiene funcionando
   en los sabores que lo incluyen (rollback), pero no se configura ni se prueba.
4. **HLS nativo en el player.** El player web consume el HLS de Outpace
   (`/streams/ace/<id>.m3u8`, ruta nativa confirmada en `docs/native-api.md`) en
   vez del remux con ffmpeg. ffmpeg/ffprobe siguen en la imagen, pero solo para
   grabaciones (DVR), `probe_media` (bitrate) y transcodificación experimental del
   tuner — nunca para el player.
5. **Todo claro antes de desplegar.** Ninguna fase de despliegue hasta cerrar las
   decisiones y validar el plan (Fase 0).
6. **Outpace 1.6.0.** Subimos de 1.5.1 a 1.6.0. Pin en el Dockerfile (línea 289):
   `ghcr.io/outpace-stream/outpace-engine:1.6.0` con digest
   `sha256:a5ba3ed731a757efcdd5a8cb1a069a3e617b6569ba616f200f682e9b05ab63d0`.
   Motivos (release notes 1.6.0):
   - `OUTPACE_MEDIA_CORS_ORIGINS` (opt-in): los players del navegador pueden leer
     las rutas de media — clave para la Fase 2 (HLS nativo).
   - Playlists nativas con URLs relativas → funcionan bajo sub-path/reverse proxy.
   - `preferred_audio_language=` en `/ace/getstream` y `/ace/manifest.m3u8`
     (selección de pista de audio).
   - Más streams suenan por HLS y MPEG-TS crudo (AAC-only, MPEG-2, solo audio);
     conversión de audio opt-in (E-AC-3, LATM-AAC, subtítulos DVB/teletext).
   - Mejor rendimiento en enlaces lentos y de alta latencia (TV box detrás de
     VPN): no vuelve a pedir datos que ya están llegando, sustituye peers que
     nunca entregan y omite escenas repetidas (`OUTPACE_SKIP_REPEATS`).
   - VOD con varios lectores a la vez y menos memoria; nuevas rutas de solo
     lectura (`/engine`, `/events`, `/streams/ace/<id>/peers|pieces|log`,
     `/broadcasts`) y `POST /streams/ace/<id>` para precalentar sin viewer.
   - Settings en fichero de config (`outpace.toml`), cambiables en caliente vía API.

   El PR #368 se validó contra 1.5.1, así que el bump exige revalidación
   (Fase 1). El binario/imagen 1.5.1 queda disponible para rollback.

## Fases

### Fase 0 — Revisión y aclaración

Objetivo: tenerlo todo claro antes de tocar código o desplegar (decisión 5).

- Revisar el PR #368 y el código actual: `player_service.py`, `tuner_remux.py`,
  `engine_client.py`, `channel_status_service.py`, `system_services_service.py`.
- Entender la API HLS nativa de Outpace (`/streams/ace/<id>.m3u8`,
  `/ace/manifest.m3u8`, superficies nativas `/streams` y `/vod`).
- Revalidar el contrato de 1.6.0 contra lo que usa el scraper: la compat-matrix
  de v1.6.0 mantiene el subconjunto Ace (`/ace/getstream`, `/ace/r|stat|cmd`,
  `/ace/manifest.m3u8`, `/server/api`, `/webui/api/service` con envelope
  `result`), pero hay que comprobar `OUTPACE_SKIP_REPEATS` (activado por defecto
  en 1.6.0) contra el contador `downloaded` que usa `SustainedGrowth` para
  confirmar señal (`downloaded` cuenta bytes MPEG-TS entregados, no el payload
  de entrada).
- **Selector `ih:` vs la regex de `session_url` (`engine_probe.py:106`).** En
  1.6.0 las sesiones de infohash devuelven ids canónicos `ih:<infohash>`, y la
  regex del scraper sólo acepta `cid:<40hex>` o `[a-zA-Z0-9_-]+` (sin dos
  puntos). El flujo normal por content_id sí encaja (`cid:`), pero si se
  reproduce infohash directo hay que ampliar la regex o usar `cid:`. Verificar.
- **Resolvedor de búsqueda.** `get_content_id` es echo-only en Outpace (no
  resuelve infohash→content_id). Evaluar el adaptador `GET /search` (opt-in
  `OUTPACE_COMPAT_ACESTREAM_SERVICES=1`) como búsqueda por nombre, o reproducir
  infohashes directo con `ih:`.
- Aclarar: selección de pista de audio (ahora vía `preferred_audio_language` y la
  política global `OUTPACE_HLS_AUDIO_NORMALIZE`), subtítulos, modo
  `compatibility`, y cómo encaja el HLS nativo con `PLAYER_MAX_SESSIONS` y
  `PLAYER_HLS_DIR`.
- Salida: panorama claro y preguntas abiertas respondidas.

### Fase 1 — Bump a Outpace 1.6.0

Objetivo: cambiar el pin del Dockerfile y revalidar (decisión 6).

- Dockerfile línea 289: `1.5.1@sha256:3f4fc60a…` →
  `1.6.0@sha256:a5ba3ed731a757efcdd5a8cb1a069a3e617b6569ba616f200f682e9b05ab63d0`.
- Cambiar inputs de build toca el tier `images`: `bash scripts/ci/local_gate.sh`
  por tiers (docs/application/images), tests de packaging y journey en vivo.
- Checks de canal tras el bump: `SustainedGrowth` y el contador `downloaded` con
  `OUTPACE_SKIP_REPEATS` activo.
- Vigilar (específico de 1.6.0):
  - La API de settings no tiene autenticación: solo es segura mientras el engine
    hace bind a loopback (`ACESTREAM_BIND_ALL=false`). Si se publica 6878, abrir.
    El Host check (`http.allowed_hosts`) rechaza peticiones cross-origin del
    navegador; con `*` cualquier Origin se rechaza (`host_guard_off`).
  - `/var/lib/outpace/outpace.toml` se lee al arrancar si existe; uno inválido o
    con claves desconocidas **detiene el arranque**. `OUTPACE_CONFIG` /
    `--no-config` como salida.
  - `OUTPACE_SESSION_BUFFER` por encima de 1048576 ahora **detiene el arranque**
    (cambio de comportamiento; antes sólo limitaba).
  - La imagen 1.6.0 ya no exporta `OUTPACE_BIND`, `OUTPACE_RTMP_BIND` ni
    `OUTPACE_DATA_DIR` como variables (valores en el fichero de defaults);
    `start-outpace` los exporta explícitamente, así que no hay impacto, pero
    conviene comprobarlo.
  - La release es muy nueva (2026-12-24) y sus notas dicen "no live playback
    tested for this release as a whole": revalidar en serio.
- Rollback: mantener el binario/imagen 1.5.1 disponible (1.5.1 ignora
  `outpace.toml`, no acepta `--set`, y las rutas nuevas responden 404).

### Fase 2 — HLS nativo en el player

Objetivo: quitar ffmpeg del player (decisión 4).

- Modificar `player_service.py` para consumir el HLS de Outpace en vez de lanzar
  ffmpeg (video copy, audio AAC, HLS out).
- Mantener ffmpeg solo para grabaciones, `probe_media` y tuner.
- Gestionar pista de audio y subtítulos desde el HLS de Outpace
  (`preferred_audio_language`; política `OUTPACE_HLS_AUDIO_NORMALIZE`).
- **CORS:** el compose de Outpace reenvía `OUTPACE_MEDIA_CORS_ORIGINS`; el
  `docker-compose.yml` del scraper **no**. Si el player del navegador lee las
  rutas de media desde otro origen, hay que añadirlo al compose (o servir las
  rutas desde el mismo origen vía el backend, sin CORS).
- Tests backend + journey en vivo (el cambio toca playback).

### Fase 3 — Desplegar scraper-outpace en el VPS

Objetivo: poner a correr el sabor `scraper-outpace` en el VPS de 4 GB.

- Construir la imagen: `docker build --target scraper-outpace -t <tag> .`
- docker-compose con `ENABLE_ACESTREAM_ENGINE=true` (el compose pisa el ENV de la
  imagen con `false`).
- Volúmenes: estado de Outpace en `/var/lib/outpace` (+ `/var/lib/outpace-check`);
  `PLAYER_HLS_DIR` fuera de `/dev/shm` si se personaliza.
- WARP a nivel de contenedor (`ENABLE_WARP=true`); el sync con Gluetun es
  compatible (comando `exec /opt/acestream/start-playback-engine`).
- `ACESTREAM_BIND_ALL=false` por defecto; `true` solo si se publica 6878.

### Fase 4 — Configuración

Objetivo: ajustar la app a Outpace.

- `ace_engine_url` = `http://127.0.0.1:6878` (default sembrado por la migración
  `4e3b1a9c8f21`, sin cambios).
- `use_acexy=false`.
- Prebuffer: `OUTPACE_PREBUFFER_MS` (3000 por defecto) y
  `OUTPACE_PREBUFFER_TIMEOUT_MS` (5000). El default nativo de 1.6.0 para TS
  directo es 30000, pero `start-outpace` lo pisa a 3000 a propósito.
- Checker dedicado: `ENABLE_ACESTREAM_CHECK_ENGINE=true` (Outpace en 6880,
  prebuffer 0, peer 8622).

### Fase 5 — Pulido

Objetivo: completar y optimizar.

- VOD/grabaciones vía la superficie nativa `/vod` de Outpace.
- Sportarr (ya incluido en el PR #368): probarlo si interesa.
- Privacidad: ¿el engine reporta a outpace-stream o se desactivan las stats?
- Multi-arch: amd64, arm64, armv7 (Outpace trae binarios precompilados).

## Riesgos / preguntas abiertas

- El HLS nativo de Outpace: ¿expone múltiples pistas de audio y subtítulos como
  los espera el player? Verificar en Fase 0.
- `get_content_id` de Outpace es "echo only" (no resuelve infohash→content_id).
  El flujo de búsqueda necesita el adaptador `GET /search`
  (`OUTPACE_COMPAT_ACESTREAM_SERVICES=1`) o reproducir infohashes directo.
- Selector `ih:` (1.6.0) vs la regex de `session_url` (`engine_probe.py:106`):
  los ids `ih:` con dos puntos no encajan; verificar si se reproduce infohash
  directo. El flujo por content_id (`cid:`) sí encaja.
- Concurrencia multi-sesión (player + checks + grabaciones a la vez).
- Interacción con WARP (el contenedor lo gestiona; Outpace en modo direct).
- `PLAYER_MAX_SESSIONS` y `PLAYER_HLS_DIR` siguen aplicando al HLS de Outpace.
- `OUTPACE_SKIP_REPEATS` (por defecto en 1.6.0) vs el contador `downloaded` de
  `SustainedGrowth`: comprobar que los checks de canal siguen pasando.
- API de settings sin autenticación en 1.6.0: segura solo con bind loopback.
- Tracker privado en dirección compartida/reservada (p. ej. Tailscale
  `100.64.x.x`): requiere `OUTPACE_TRACKER_ALLOW_NON_GLOBAL=1`.
- Coste CPU de 1.6.0: ~2% más instrucciones por chunk recibido (#837) y ~6% en
  filtrado de paquetes MPEG-TS (#848); relevante en el VPS de 4 GB.

## Referencias

- PR #368 (merge `7c695c4`, 2026-12-20): Outpace 1.5.1 en los cinco sabores.
- Release notes de 1.6.0: `docs/releases/1.6.0.md` (outpace-engine v1.6.0).
- `docker/scripts/start-outpace`: cómo se arranca Outpace.
- `Dockerfile` (target `scraper-outpace`): configuración del sabor.
- Docs de Outpace: `docs/protocol/compat-matrix.md`, `docs/native-api.md`.
- `AGENTS.md` (sección "Project rules: Outpace integration"): reglas de trabajo.