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
   vez del remux con ffmpeg. **El backend proxya** ese HLS (mismo origen, sin
   CORS, conserva el token de media; funciona con `ACESTREAM_BIND_ALL=false`,
   Outpace en loopback). El modo `compatibility` (libx264) se **descarta**: solo
   HLS nativo, sin re-encode. ffmpeg/ffprobe siguen en la imagen, pero solo para
   grabaciones (DVR), `probe_media` (bitrate) y transcodificación experimental del
   tuner — nunca para el player. Los streams `url:` (HTTP) se sirven directo o con
   ffmpeg (decidir en Fase 2).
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

### Fase 0 — Revisión y aclaración  (HECHA — hallazgos abajo)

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
- Aclarar: selección de pista de audio, subtítulos, modo `compatibility`, y cómo
  encaja el HLS nativo con `PLAYER_MAX_SESSIONS` y `PLAYER_HLS_DIR`.

#### Hallazgos de la Fase 0

**Modelo actual del player** (`player_service.py` + `engine_client.py` +
`api/endpoints/player.py`):
- Un proceso ffmpeg por `(content_id, audio_index, subtitle_index,
  compatibility)`. Lee el `playback_url` del engine
  (`/ace/getstream?id=<cid>&pid=<pid>&format=json`) y escribe `index.m3u8` +
  `seg%05d.ts` (+ `index_vtt.m3u8` si hay subtítulo) en
  `PLAYER_HLS_DIR/<session_id>` (32-hex).
- El backend sirve ese HLS **desde el mismo origen**:
  `/api/v1/player/sessions/<id>/index.m3u8`, `video.m3u8`, `subtitles.m3u8`,
  segmentos `seg#####.ts` / `index##.vtt`, con un `token` de media opcional
  añadido a las URLs. Hoy **no hay CORS** (mismo origen).
- Las pistas de audio/subtítulos se parsean del **stderr de ffmpeg**
  (`Stream #0:N … Audio/Subtitle:`) → `AudioTrack(index, language, codec,
  channel_layout)` y `SubtitleTrack(index, language, codec, supported)`. El
  selector del player es por **índice** (`0:a:N` / `0:s:N`).
- `compatibility`: re-encode con libx264 (≤1280x720, fps 30, `-crf 23`), máx. 1
  sesión a la vez; se detiene si hay grabación activa.
- Streams `url:` (HTTP/broadcaster): `PlayerHTTPSource` (proxy vigilado), no
  pasan por el engine acestream.
- Stats/reaper: `_refresh_stats` lee `stat_url` del engine; reaper por
  idle (20 s) / sin viewers (5 s) / error (60 s); `hls_ready` exige ≥2
  segmentos.

**Implicaciones para el HLS nativo (Fase 2):**
- **Servicio / CORS:** hoy mismo-origen (sin CORS). Con HLS nativo, dos
  opciones: (a) el backend **proxya** `/streams/ace/<id>.m3u8` + segmentos
  (mismo origen, conserva el token, sin CORS — más trabajo); (b) el navegador
  lee Outpace directo (otro origen, 6878) → necesita
  `OUTPACE_MEDIA_CORS_ORIGINS` y cambia el modelo de token/acceso. Decidir en
  Fase 2.
- **Audio:** de índice (ffmpeg `0:a:N`) a **idioma**
  (`preferred_audio_language`) + política global (primer ADTS AAC, o
  `OUTPACE_HLS_AUDIO_NORMALIZE`). Outpace entrega un packager por pista
  (variantes: máx. 4/sesión, 8 totales). El esquema `AudioTrack` y el selector
  del player pasan de índice a idioma.
- **Subtítulos (pregunta abierta):** ¿el HLS nativo expone
  `#EXT-X-MEDIA:TYPE=SUBTITLES`? La compat-matrix solo confirma subtítulos
  DVB/teletext vía conversión de audio opt-in. **Verificar en Fase 2**; si el
  HLS nativo no los expone, o se mantienen con ffmpeg o el player los pierde.
- **`compatibility`:** el HLS nativo no re-encode vídeo, así que no se logra con
  HLS nativo solo. Mantener ffmpeg para `compatibility` (encaja con
  "transcodificación experimental del tuner") o descartarlo. Decidir en Fase 2.
- **Streams `url:`:** el HLS nativo es solo acestream; los `url:` mantienen la
  ruta ffmpeg (o servicio directo).
- **`get_content_id` echo-only:** `resolve_content_id(infohash)`
  (`engine_client.py:155`) falla con Outpace. Alternativas: `GET /search`
  (opt-in `OUTPACE_COMPAT_ACESTREAM_SERVICES=1`) para búsqueda por nombre, o
  reproducir infohash directo con `ih:`.
- **Selector `ih:` vs regex:** `engine_probe.py:106` (`session_url`) solo acepta
  `cid:<40hex>` o `[a-zA-Z0-9_-]+`; los `ih:` (con dos puntos) no encajan.
  Afecta a los **checks de canal** si se reproduce infohash directo; el flujo por
  content_id (`cid:`) sí encaja. El player usa `/streams/ace/<id>.m3u8` directo,
  así que la regex importa sobre todo para el check.
- **`PLAYER_MAX_SESSIONS` / `PLAYER_HLS_DIR`:** con HLS nativo, Outpace gestiona
  las sesiones (4096 leases, 6 h). `PLAYER_MAX_SESSIONS` sigue limitando
  sesiones concurrentes del player; `PLAYER_HLS_DIR` queda sin uso si el
  navegador lee Outpace directo, o se usa si el backend proxya/cachea.
- **Stats/reaper:** las sesiones pasan a ser de Outpace (no procesos ffmpeg); el
  reaper y `_refresh_stats` deben adaptarse (stats vía `/streams/ace/<id>/status`
  o `/ace/stat`).

### Fase 1 — Bump a Outpace 1.6.0  (PIN HECHO — PR #369; revalidación con Docker pendiente)

Objetivo: cambiar el pin del Dockerfile y revalidar (decisión 6).

Estado (2026-12-25): pin y sincronización de versiones hechos en la rama
`bump/outpace-1.6.0` (commit `d18bd7d9`, 5 archivos: Dockerfile,
`docs/builder/runtime-options.json`, `docker/testdata/outpace_acceptance.py`,
`backend/tests/test_acestream_status.py`, `wiki/Docker.md`). PR
[Pipepito#369](https://github.com/Pipepito/acestream-scraper/pull/369).
Verificado: digest del tag `1.6.0` contra GHCR (coincide con el pin);
`start-outpace` no se ve afectado por la supresión de `OUTPACE_BIND` /
`OUTPACE_RTMP_BIND` / `OUTPACE_DATA_DIR` en 1.6.0 (los exporta explícitamente);
contratos locales en verde (`validate_documentation.py`,
`validate_docker_docs_contract.py` 27/27, `validate_command_builder.sh`).
Pendiente (requiere Docker): tier `images` (build de sabores +
`outpace --version` = 1.6.0), acceptance en contenedor desechable, y checks de
canal en vivo (`SustainedGrowth`/`downloaded` con `OUTPACE_SKIP_REPEATS`).
Revalidación obligatoria antes de desplegar (la release 1.6.0 no tiene
playback en vivo testeado como conjunto).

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

Objetivo: quitar ffmpeg del player (decisión 4). Basarse en los hallazgos de la
Fase 0.

- Modificar `player_service.py` para consumir el HLS de Outpace en vez de lanzar
  ffmpeg (para streams acestream). El **backend proxya** el HLS de Outpace
  (mismo origen, sin CORS, conserva el token; decisión 4).
- `compatibility` se **descarta**: solo HLS nativo, sin re-encode (decisión 4).
- Mantener ffmpeg solo para grabaciones, `probe_media` y tuner; los streams
  `url:` (HTTP) se sirven directo o con ffmpeg (decidir aquí).
- Audio por idioma (`preferred_audio_language`) en vez de índice; adaptar
  `AudioTrack` y el selector del player.
- Verificar subtítulos en el HLS nativo (`#EXT-X-MEDIA:TYPE=SUBTITLES`); si no
  los expone, decidir mantener ffmpeg para ellos o perderlos.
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

## Listas de canales y Outpace

Servir listas de canales es **agnóstico del engine**: las URLs de reproducción se
construyen desde un patrón `base_url` + el `content_id` del canal, y la conexión
al engine va por la ruta de compatibilidad `/ace/getstream`, que Outpace soporta.
Hay tres formatos:

1. **Listas M3U** (`/api/v1/m3u`, `/tv-channels/m3u`, `/all-streams/m3u`) — para
   Kodi/IPTV. `PlaylistService` genera el M3U desde los canales; cada entrada
   lleva una URL de reproducción de `_stream_link(base_url, channel_id)`:
   - `acestream://` (default) → `acestream://<cid>`, el player lo resuelve.
   - patrón con `{channel_id}` → p. ej.
     `http://engine:6878/ace/getstream?id={channel_id}`, apunta directo al engine.
   - patrón con `{tv_channel_id}` → `/tuner/channel/{tv_channel_id}.ts` (relay).
   - streams con `stream_url` propio (IPTV HTTP) → tal cual, o vía `/live/` o el relay.
2. **M3U del tuner** (`/api/v1/tuner/playlist.m3u` + `lineup.json`) — para
   Jellyfin/Plex/Sportarr. `build_playlist_m3u`: todas las URLs apuntan al
   **relay** (`{base}/tuner/channel/{tv_channel_id}.ts`), no al engine. EPG en
   `/tuner/epg.xml`.
3. **Relay del tuner** (`/api/v1/tuner/channel/<id>.ts`) — `relay_engine_stream`
   arranca una sesión del engine (`/ace/getstream?id=<cid>&format=json` →
   `playback_url`), sigue el 302 del engine (mientras siga en su host) y reenvía
   MPEG-TS de 64 KiB; para la sesión al salir. `relay_registry.try_open` limita
   los relays concurrentes.

**Con Outpace:** las listas funcionan sin cambios vía `/ace/getstream` (compat).
- Listas M3U: con `base_url` apuntando a Outpace
  (`http://localhost:6878/ace/getstream?id={channel_id}`), el player conecta
  directo a Outpace (MPEG-TS). Con `acestream://`, el player resuelve el enlace.
- Relay del tuner: el backend se conecta a Outpace vía `/ace/getstream` y
  reenvía MPEG-TS a Jellyfin/Plex/Sportarr.

**No mezclar con la Fase 2:** el player web (navegador) pasa al HLS nativo
(`/streams/ace/<id>.m3u8`), pero las listas M3U y el tuner siguen usando el
MPEG-TS del engine (compat o relay), **no** el HLS nativo. No necesitan cambios
para Outpace. El `get_content_id` echo-only no afecta a las listas (usan el
`content_id` ya resuelto); sólo importa en el flujo de búsqueda/importación.

## Riesgos / preguntas abiertas

- ~~El HLS nativo expone múltiples pistas de audio~~ → **parcialmente
  respondido** (Fase 0): audio por idioma (`preferred_audio_language`), un
  packager por pista (variantes). Subtítulos: **abierto**, verificar si el HLS
  nativo los expone.
- ~~`get_content_id` echo-only~~ → **respondido**: no resuelve
  infohash→content_id. Usar `GET /search` (opt-in) o reproducir infohash
  directo con `ih:`.
- ~~Selector `ih:` vs regex (`engine_probe.py:106`)~~ → **respondido**: los `ih:`
  no encajan; afecta a los checks de canal con infohash directo. El flujo por
  content_id (`cid:`) sí encaja.
- Concurrencia multi-sesión (player + checks + grabaciones a la vez): abierto.
- Interacción con WARP (el contenedor lo gestiona; Outpace en modo direct):
  abierto.
- `PLAYER_MAX_SESSIONS` y `PLAYER_HLS_DIR` siguen aplicando al HLS de Outpace:
  **respondido** (Fase 0): Outpace gestiona sesiones; el reaper/stats del player
  deben adaptarse.
- `OUTPACE_SKIP_REPEATS` (por defecto en 1.6.0) vs el contador `downloaded` de
  `SustainedGrowth`: comprobar que los checks de canal siguen pasando.
- API de settings sin autenticación en 1.6.0: segura solo con bind loopback.
- Tracker privado en dirección compartida/reservada (p. ej. Tailscale
  `100.64.x.x`): requiere `OUTPACE_TRACKER_ALLOW_NON_GLOBAL=1`.
- Coste CPU de 1.6.0: ~2% más instrucciones por chunk recibido (#837) y ~6% en
  filtrado de paquetes MPEG-TS (#848); relevante en el VPS de 4 GB.
- ~~`compatibility` (libx264)~~ → **descartado** (decisión 4): solo HLS nativo,
  sin re-encode. Streams `url:` (HTTP): decidir si se sirven directo o con ffmpeg
  en Fase 2.

## Referencias

- PR #368 (merge `7c695c4`, 2026-12-20): Outpace 1.5.1 en los cinco sabores.
- Release notes de 1.6.0: `docs/releases/1.6.0.md` (outpace-engine v1.6.0).
- `docker/scripts/start-outpace`: cómo se arranca Outpace.
- `Dockerfile` (target `scraper-outpace`): configuración del sabor.
- Docs de Outpace: `docs/protocol/compat-matrix.md`, `docs/native-api.md`.
- `AGENTS.md` (sección "Project rules: Outpace integration"): reglas de trabajo.