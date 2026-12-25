# syntax=docker/dockerfile:1.7

# A stable epoch keeps identical exported layers identical across fresh checkouts.
# Build with rewrite-timestamp=true (see build_multiarch_images.sh). Do not use
# the application commit time here: that would change every dependency layer.
ARG SOURCE_DATE_EPOCH=946684800

# Two Python interpreters live in the engine-bearing images and they are
# pinned independently:
#   APP_PYTHON_VERSION             the FastAPI app's runtime (scraper flavors can
#                                  track the latest CPython; 3.13 is the newest
#                                  release with full wheel coverage on arm/v7).
#   ACESTREAM_ENGINE_PYTHON_VERSION the interpreter the upstream x86_64 engine
#                                  links against (docker/manifests/acestream.json
#                                  install.python_version; 3.2.x -> 3.10). The
#                                  Android engine on ARM ships its own CPython 3.8.
ARG APP_PYTHON_VERSION=3.13
ARG ACESTREAM_ENGINE_PYTHON_VERSION=3.10
# ZeroNet has its own Python 3.11 runtime and dependency set under
# /opt/zeronet, independent of the application and AceStream interpreters.
ARG ZERONET_PYTHON_VERSION=3.11

# ARM64 and ARMv7 use the maintained, non-premium-gated Android payloads packaged
# by jopsis. Pin the multi-arch manifest digest as well as the human-readable tag:
# upstream tag changes can never silently alter a release build.
ARG ACESTREAM_COMMUNITY_IMAGE=jopsis/acestream:v3.2.17-fix@sha256:506c4215115d8b0ac1e24f4c67c954f0dbf86e4b4ea508582e497d8c920e9933

FROM ${ACESTREAM_COMMUNITY_IMAGE} AS acestream-community-source

# Static assets are platform-independent: build them once on the build host
# (no QEMU) and COPY the output into every target platform.
FROM --platform=$BUILDPLATFORM node:26.15.1-slim AS frontend-builder

WORKDIR /build/frontend

COPY frontend/package*.json ./
RUN npm ci --ignore-scripts

COPY frontend/ ./
COPY version.txt /build/version.txt
RUN npm run build


FROM python:${APP_PYTHON_VERSION}-slim AS python-deps

WORKDIR /build/backend

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        build-essential \
        python3-dev \
        libffi-dev \
    && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt ./requirements.txt
RUN pip install --upgrade pip setuptools wheel \
    && pip install --prefix=/install -r requirements.txt


FROM python:${ACESTREAM_ENGINE_PYTHON_VERSION}-slim AS acestream-installer

# Engine selection is manifest-driven per target platform: install-acestream.sh
# reads docker/manifests/acestream.json for $TARGETPLATFORM (linux/amd64 ->
# upstream x86_64 tarball and both ARM platforms -> their matching variant from
# the pinned jopsis OCI image) and prefers the vendored archives under
# docker/vendor/ over network downloads. Explicit build-args override the
# manifest; ACESTREAM_SOURCE=fixture installs the contract-test fixture.
ARG TARGETPLATFORM
ARG ACESTREAM_SOURCE=auto
ARG ACESTREAM_DOWNLOAD_URL=
ARG ACESTREAM_DOWNLOAD_SHA256=
ARG ACESTREAM_ARCHIVE_TYPE=
ARG ACESTREAM_STRIP_COMPONENTS=
ARG ACESTREAM_INSTALL_KIND=
ARG ACESTREAM_BINARY_PATH=
ARG ACESTREAM_VENDORED_FILE=
ARG ACESTREAM_MIRROR_URLS=
ARG ACESTREAM_ANDROID_ABI=
ARG ACESTREAM_BIONIC_URL=
ARG ACESTREAM_BIONIC_SHA256=
ARG ACESTREAM_BIONIC_VENDORED_FILE=
ARG ACESTREAM_BIONIC_MIRROR_URLS=
ARG ACESTREAM_BIONIC_LIBDIR=
ARG ACESTREAM_BIONIC_LINKER=
ARG ACESTREAM_ENGINE_PYTHON_VERSION
ARG ACESTREAM_PYTHON_VERSION=${ACESTREAM_ENGINE_PYTHON_VERSION}

ENV TARGETPLATFORM=${TARGETPLATFORM} \
    ACESTREAM_SOURCE=${ACESTREAM_SOURCE} \
    ACESTREAM_DOWNLOAD_URL=${ACESTREAM_DOWNLOAD_URL} \
    ACESTREAM_DOWNLOAD_SHA256=${ACESTREAM_DOWNLOAD_SHA256} \
    ACESTREAM_ARCHIVE_TYPE=${ACESTREAM_ARCHIVE_TYPE} \
    ACESTREAM_STRIP_COMPONENTS=${ACESTREAM_STRIP_COMPONENTS} \
    ACESTREAM_INSTALL_KIND=${ACESTREAM_INSTALL_KIND} \
    ACESTREAM_BINARY_PATH=${ACESTREAM_BINARY_PATH} \
    ACESTREAM_VENDORED_FILE=${ACESTREAM_VENDORED_FILE} \
    ACESTREAM_MIRROR_URLS=${ACESTREAM_MIRROR_URLS} \
    ACESTREAM_ANDROID_ABI=${ACESTREAM_ANDROID_ABI} \
    ACESTREAM_BIONIC_URL=${ACESTREAM_BIONIC_URL} \
    ACESTREAM_BIONIC_SHA256=${ACESTREAM_BIONIC_SHA256} \
    ACESTREAM_BIONIC_VENDORED_FILE=${ACESTREAM_BIONIC_VENDORED_FILE} \
    ACESTREAM_BIONIC_MIRROR_URLS=${ACESTREAM_BIONIC_MIRROR_URLS} \
    ACESTREAM_BIONIC_LIBDIR=${ACESTREAM_BIONIC_LIBDIR} \
    ACESTREAM_BIONIC_LINKER=${ACESTREAM_BIONIC_LINKER} \
    ACESTREAM_PYTHON_VERSION=${ACESTREAM_PYTHON_VERSION} \
    ACESTREAM_MANIFEST=/tmp/acestream-manifest.json \
    ACESTREAM_VENDOR_ROOT=/tmp/acestream-vendor \
    ACESTREAM_SCRIPTS_DIR=/usr/local/lib/acestream-install

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        bash \
        ca-certificates \
        curl \
        tar \
        unzip \
        gcc \
    && rm -rf /var/lib/apt/lists/*

COPY docker/testdata/acestream/ /tmp/acestream-fixture/
COPY docker/manifests/acestream.json /tmp/acestream-manifest.json
COPY docker/scripts/install-acestream.sh docker/scripts/acestream_manifest.py /usr/local/lib/acestream-install/
COPY docker/scripts/acestream-android/ /usr/local/lib/acestream-install/acestream-android/
# The source is copied into this throwaway installer stage for every platform;
# install-acestream.sh selects it only for manifest entries with kind=oci-image.
COPY --from=acestream-community-source /acestream/ /tmp/acestream-community/acestream/
COPY --from=acestream-community-source /system/ /tmp/acestream-community/system/
# The vendored archives (~250 MB) are bind-mounted, not copied, so they never
# land in a layer.
RUN --mount=type=bind,source=docker/vendor,target=/tmp/acestream-vendor,readonly \
    chmod +x /usr/local/lib/acestream-install/install-acestream.sh \
    && /usr/local/lib/acestream-install/install-acestream.sh


FROM python:${ACESTREAM_ENGINE_PYTHON_VERSION}-slim AS engine-python

# No package manager is needed by the shipped engine interpreter. Remove its
# vendored dependencies and bootstrap wheels, not just their metadata.
RUN python -m pip uninstall --yes pip setuptools wheel \
    && rm -rf /usr/local/lib/python*/ensurepip


# Kubo (go-ipfs) is rebuilt from pinned upstream source with reviewed module
# locks and a patched Go toolchain, cross-compiled without QEMU. Upstream ships
# linux-amd64 and linux-arm64 only — on linux/arm/v7 the stage produces an
# empty /opt/ipfs/bin and the image ships without IPFS.
FROM --platform=$BUILDPLATFORM golang:1.27.5-bookworm AS ipfs-installer

ARG TARGETPLATFORM
ARG KUBO_VERSION=v0.43.2

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl tar \
    && rm -rf /var/lib/apt/lists/*

COPY docker/ipfs/go.mod docker/ipfs/go.sum /usr/local/lib/ipfs-install/
COPY docker/scripts/install-ipfs.sh /usr/local/lib/ipfs-install/install-ipfs.sh
RUN chmod +x /usr/local/lib/ipfs-install/install-ipfs.sh \
    && TARGETPLATFORM=${TARGETPLATFORM} KUBO_VERSION=${KUBO_VERSION} \
       /usr/local/lib/ipfs-install/install-ipfs.sh


# Self-contained ZeroNet node (zeronet-conservancy), bundled for linux/amd64
# and linux/arm64. 32-bit ARM still gets an empty /opt/zeronet + metadata
# (gevent has no armv7l wheels); see docker/scripts/install-zeronet.sh.
#
# The stage runs on $TARGETPLATFORM, not $BUILDPLATFORM: the pip wheels and
# the staged CPython prefix are native code and have to match the platform
# they will run on. That means arm64 image builds emulate this stage through
# binfmt instead of skipping it, which is the cost of having the node there.
#
# The whole CPython prefix is staged into /opt/zeronet/python because the
# runtime image runs the app on a different interpreter version.
FROM --platform=$TARGETPLATFORM python:${ZERONET_PYTHON_VERSION}-slim AS zeronet-installer

ARG TARGETPLATFORM
# Pinned by commit and fetched by commit (see install-zeronet.sh): this is the
# first zeronet-conservancy state that carries src/DHT, so peer discovery
# actually works. The old v0.7.10 pin predates DHT entirely.
ARG ZERONET_REF=main
ARG ZERONET_COMMIT=81d3ffc6bdfb600e9a1d4a091f1ceb131d92c4f1

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates git \
    && rm -rf /var/lib/apt/lists/*

COPY docker/zeronet/requirements.txt /tmp/zeronet-requirements.txt
COPY docker/scripts/install-zeronet.sh /usr/local/lib/zeronet-install/install-zeronet.sh
RUN chmod +x /usr/local/lib/zeronet-install/install-zeronet.sh \
    && TARGETPLATFORM=${TARGETPLATFORM} ZERONET_REF=${ZERONET_REF} ZERONET_COMMIT=${ZERONET_COMMIT} \
       /usr/local/lib/zeronet-install/install-zeronet.sh


# Go cross-compiles: build on the build host for the target platform instead
# of running the toolchain under QEMU (and pulling golang for every arch).
FROM --platform=$BUILDPLATFORM golang:1.27.5-bookworm AS acexy-builder

ARG ACEXY_REPO
ARG ACEXY_REF
# Vendored source archive under docker/vendor/acexy (see its README): used when
# present so builds need no GitHub egress; ACEXY_SHA256 must match it.
ARG ACEXY_VENDORED_FILE
ARG ACEXY_SHA256
ARG ACEXY_BINARY_NAME=acexy
ARG TARGETOS
ARG TARGETARCH
ARG TARGETVARIANT

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates git \
    && rm -rf /var/lib/apt/lists/*

COPY docker/testdata/acexy/ /tmp/acexy-fixture/

# Source precedence: explicit fixture -> vendored archive -> git clone -> fixture.
RUN --mount=type=bind,source=docker/vendor,target=/tmp/acexy-vendor,readonly \
    mkdir -p /src /out \
    && if [ "${ACEXY_REPO:-}" = "fixture" ]; then \
        cp -R /tmp/acexy-fixture/. /src/; \
      elif [ -n "${ACEXY_VENDORED_FILE:-}" ] && [ -f "/tmp/acexy-vendor/acexy/${ACEXY_VENDORED_FILE}" ]; then \
        echo "acexy: using vendored ${ACEXY_VENDORED_FILE}"; \
        echo "${ACEXY_SHA256}  /tmp/acexy-vendor/acexy/${ACEXY_VENDORED_FILE}" | sha256sum -c -; \
        tar -xzf "/tmp/acexy-vendor/acexy/${ACEXY_VENDORED_FILE}" -C /src --strip-components=1; \
      elif [ -n "${ACEXY_REPO:-}" ]; then \
        echo "acexy: cloning ${ACEXY_REPO} at ${ACEXY_REF}"; \
        git clone --depth 1 "$ACEXY_REPO" /src; \
        git -C /src fetch --depth 1 origin "$ACEXY_REF"; \
        git -C /src checkout FETCH_HEAD; \
      else \
        cp -R /tmp/acexy-fixture/. /src/; \
      fi \
    # Upstream acexy keeps its Go module in the acexy/ subdirectory; the
    # build fixture (and any flat fork) keeps go.mod at the root.
    && module_dir=/src \
    && if [ ! -f /src/go.mod ] && [ -f /src/acexy/go.mod ]; then module_dir=/src/acexy; fi \
    && CGO_ENABLED=0 GOOS="${TARGETOS:-linux}" GOARCH="${TARGETARCH:-amd64}" GOARM="${TARGETVARIANT#v}" \
       go build -C "$module_dir" -ldflags "-s -w" -o "/out/$ACEXY_BINARY_NAME" .


# Minimal static ffmpeg for the web player (spec 4.5): cross-compiled on the
# build host with Debian's toolchains (no QEMU), ~5-10 MB, no runtime deps.
# The vendored source is bind-mounted, not copied into a layer.
FROM --platform=$BUILDPLATFORM debian:trixie-slim AS ffmpeg-builder

ARG TARGETARCH
ARG TARGETVARIANT
ARG FFMPEG_VENDORED_FILE
ARG FFMPEG_SHA256
ARG FFMPEG_SOURCE_URL
ARG FFMPEG_MIRROR_URLS

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        build-essential ca-certificates curl make nasm pkg-config xz-utils \
    && host="$(dpkg --print-architecture)" \
    && case "${TARGETARCH}:${host}" in \
        amd64:amd64|arm64:arm64) ;; \
        amd64:*) apt-get install -y --no-install-recommends gcc-x86-64-linux-gnu libc6-dev-amd64-cross ;; \
        arm64:*) apt-get install -y --no-install-recommends gcc-aarch64-linux-gnu libc6-dev-arm64-cross ;; \
        arm:*)   apt-get install -y --no-install-recommends gcc-arm-linux-gnueabihf libc6-dev-armhf-cross ;; \
       esac \
    && case "${TARGETARCH}" in amd64|arm64) codec_arch="${TARGETARCH}" ;; arm) codec_arch=armhf ;; esac \
    && if [ "$codec_arch" != "$host" ]; then dpkg --add-architecture "$codec_arch"; apt-get update; fi \
    && apt-get install -y --no-install-recommends "libx264-dev:$codec_arch" \
    && rm -rf /var/lib/apt/lists/*

COPY docker/scripts/build-ffmpeg.sh /usr/local/lib/ffmpeg-build/build-ffmpeg.sh
RUN --mount=type=bind,source=docker/vendor,target=/tmp/ffmpeg-vendor,readonly \
    chmod +x /usr/local/lib/ffmpeg-build/build-ffmpeg.sh \
    && TARGETARCH="${TARGETARCH}" TARGETVARIANT="${TARGETVARIANT}" \
       FFMPEG_VENDORED_FILE="${FFMPEG_VENDORED_FILE}" FFMPEG_SHA256="${FFMPEG_SHA256}" \
       FFMPEG_SOURCE_URL="${FFMPEG_SOURCE_URL}" FFMPEG_MIRROR_URLS="${FFMPEG_MIRROR_URLS}" \
       /usr/local/lib/ffmpeg-build/build-ffmpeg.sh


# Extract the vendor's headless tools from its signed APT package. The desktop
# taskbar/WebView is never used in this container and brings a large GUI stack.
FROM python:${APP_PYTHON_VERSION}-slim AS warp-installer
ARG TARGETARCH
RUN mkdir -p /opt/warp-root/usr/bin /opt/warp-root/usr/share/doc/cloudflare-warp
COPY docker/scripts/install-warp-headless.sh /tmp/install-warp-headless.sh
RUN bash /tmp/install-warp-headless.sh


# Select the target-platform binary from the verified three-platform release index.
FROM ghcr.io/outpace-stream/outpace-engine:1.6.0@sha256:a5ba3ed731a757efcdd5a8cb1a069a3e617b6569ba616f200f682e9b05ab63d0 AS outpace-release

FROM python:${APP_PYTHON_VERSION}-slim AS runtime-base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    LOG_DIR=/app/logs \
    ENABLE_WARP=false \
    ENABLE_ACESTREAM_ENGINE=false \
    ENABLE_ACEXY=false \
    IMAGE_HAS_ACESTREAM=false \
    IMAGE_HAS_ACEXY=false \
    FLASK_PORT=8000 \
    ACESTREAM_HTTP_HOST=localhost \
    ACESTREAM_HTTP_PORT=6878 \
    ACEXY_HOST=localhost \
    ACEXY_PORT=6878 \
    ACEXY_STATUS_PORT=8080 \
    ENABLE_ZERONET=false \
    ENABLE_TOR=false \
    ZERONET_BINARY_PATH=/opt/zeronet/bin/zeronet \
    ZERONET_DATA_DIR=/data/zeronet \
    ZERONET_UI_PORT=43110 \
    ZERONET_FILESERVER_PORT=26552 \
    ENABLE_IPFS=false \
    IPFS_PATH=/data/ipfs \
    IPFS_BINARY_PATH=/opt/ipfs/bin/ipfs \
    IPFS_START_COMMAND="/opt/ipfs/bin/ipfs daemon --migrate=true" \
    IPFS_SWARM_PORT=4001 \
    IPFS_API_PORT=5001 \
    IPFS_GATEWAY_PORT=8081 \
    FFMPEG_BINARY_PATH=/opt/ffmpeg/bin/ffmpeg

# Cloudflare publishes cloudflare-warp for amd64 and arm64 (no 32-bit ARM), so
# those images ship warp-cli; linux/arm/v7 stays without it (ENABLE_WARP is
# unsupported there). The apt suite follows the base image's Debian codename.
ARG TARGETARCH
RUN pip install --no-cache-dir --upgrade pip setuptools wheel
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        curl \
        dbus \
        iproute2 \
        iptables \
        logrotate \
        nftables \
        procps \
        tini \
        wget \
    && case "$TARGETARCH" in amd64|arm64) \
        apt-get install -y --no-install-recommends tor gnupg2 libcap2-bin \
            libnss3-tools libpcap0.8 libtss2-esys-3.0.2-0t64 libtss2-tctildr0t64 ;; \
    esac \
    && rm -rf /var/lib/apt/lists/*

COPY --link --from=warp-installer /opt/warp-root/usr/bin/ /usr/bin/
COPY --link --from=warp-installer /opt/warp-root/usr/share/doc/cloudflare-warp/ /usr/share/doc/cloudflare-warp/
RUN case "$TARGETARCH" in amd64|arm64) \
        setcap cap_setuid,cap_setgid,cap_net_raw,cap_dac_read_search,cap_net_admin,cap_net_bind_service,cap_sys_ptrace+ei /usr/bin/warp-svc \
        && for tool in warp-cli warp-svc warp-dex warp-diag; do \
            ldd "/usr/bin/$tool" > /tmp/warp-libraries \
            && ! grep -q 'not found' /tmp/warp-libraries || exit 1; \
        done \
        && warp-cli --version ;; \
    esac \
    && rm -f /tmp/warp-libraries

COPY --link --from=python-deps /install /usr/local
# Runtime dependencies are built above. Shipping pip/ensurepip would retain
# vulnerable private copies of urllib3/msgpack/setuptools inside their wheels.
RUN python -m pip uninstall --yes pip setuptools wheel \
    && rm -rf /usr/local/lib/python*/ensurepip

# Kubo IPFS daemon (all flavors; /opt/ipfs/bin is empty on linux/arm/v7 where
# upstream ships no 32-bit ARM build — the entrypoint detects the missing
# binary and refuses ENABLE_IPFS=true there). The daemon is opt-in at runtime:
# ENABLE_IPFS=false by default. Its gateway defaults to 8081 in-container
# because Acexy already owns 8080.
COPY --link --from=ipfs-installer /opt/ipfs/ /opt/ipfs/
RUN mkdir -p /data/ipfs \
    && if [ -x /opt/ipfs/bin/ipfs ]; then ln -sf /opt/ipfs/bin/ipfs /usr/local/bin/ipfs; fi

# Bundled ZeroNet node (linux/amd64 and linux/arm64; /opt/zeronet holds just
# metadata on 32-bit ARM — the entrypoint detects the missing launcher and
# refuses ENABLE_ZERONET=true there). Opt-in at runtime: ENABLE_ZERONET=false
# by default; the scraper reaches whichever node ZERONET_URL points at either
# way. tor rides along for the ENABLE_TOR toggle, on the same platforms where
# the bundled node exists — Debian ships tor for arm64, so the only reason it
# was amd64-only was that ZeroNet was.
COPY --link --from=zeronet-installer /opt/zeronet/ /opt/zeronet/
RUN mkdir -p /data/zeronet

# Static ffmpeg/ffprobe for the web player (every flavor and platform).
COPY --link --from=ffmpeg-builder /out/ /opt/ffmpeg/bin/

# Ship the CLI in every flavor. Only scraper-outpace wires it to the supervisor.
COPY --link --from=outpace-release /usr/local/bin/outpace /usr/local/bin/outpace
COPY --link --from=outpace-release /usr/share/doc/outpace/LICENSE /usr/share/doc/outpace/LICENSE

# Runtime helpers and directories are independent of application source changes.
RUN mkdir -p /app/frontend_build /app/logs /opt/acestream/bin /opt/acexy/bin
COPY --link --chmod=755 entrypoint.sh /usr/local/bin/entrypoint.sh
COPY --link backend/capture_logs.py /usr/local/bin/capture_logs.py
COPY --link backend/engine_cache_cleanup.py /usr/local/bin/engine_cache_cleanup.py
COPY --link backend/gluetun_port.py /usr/local/bin/gluetun_port.py
COPY --link --chmod=755 warp-setup.sh /usr/local/bin/warp-setup.sh
# Optional helpers the entrypoint starts beside itself (WARP_SOCKS_PORT,
# TOR_SOCKS_PORT, WARP_ALLOW_INBOUND).
COPY --link --chmod=755 docker/scripts/warp-socks.py docker/scripts/tcp-forward.py docker/scripts/warp-inbound.sh /usr/local/bin/
COPY --link --chmod=755 healthcheck.sh /usr/local/bin/healthcheck.sh

# Linked copies keep each payload reusable when a preceding layer changes.
# All destinations here are real directories, not inherited directory symlinks.
WORKDIR /app
COPY --link backend/ /app/
COPY --link version.txt /app/version.txt
COPY --link --from=frontend-builder /build/frontend/dist/ /app/frontend_build/

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/entrypoint.sh"]
# Let entrypoint.sh build the default app command from FLASK_PORT.
# Explicit docker run / Compose commands still pass through unchanged.
CMD []

HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 CMD ["/usr/local/bin/healthcheck.sh"]


FROM runtime-base AS scraper


FROM scraper AS scraper-outpace
COPY --link --chmod=755 docker/scripts/start-outpace /opt/acestream/start-playback-engine
COPY --link --chmod=755 docker/scripts/start-outpace /opt/acestream/start-check-engine
ENV IMAGE_HAS_ACESTREAM=true \
    ACESTREAM_BINARY_PATH=/usr/local/bin/outpace \
    ACESTREAM_BIND_ALL=false \
    ACESTREAM_START_COMMAND="exec /opt/acestream/start-playback-engine" \
    ENABLE_ACESTREAM_ENGINE=true


FROM scraper AS scraper-acestream

# Graft the engine's interpreter from the official slim image. Two Pythons
# coexist: APP_PYTHON_VERSION for the FastAPI app and
# ACESTREAM_ENGINE_PYTHON_VERSION for the x86_64 AceStream engine (its binary
# links libpython<version>.so.1.0 directly). Harmless on ARM, where the
# Android engine brings its own CPython.
ARG ACESTREAM_ENGINE_PYTHON_VERSION
COPY --link --from=engine-python /usr/local/bin/python${ACESTREAM_ENGINE_PYTHON_VERSION} /usr/local/bin/python${ACESTREAM_ENGINE_PYTHON_VERSION}
COPY --link --from=engine-python /usr/local/lib/python${ACESTREAM_ENGINE_PYTHON_VERSION} /usr/local/lib/python${ACESTREAM_ENGINE_PYTHON_VERSION}
COPY --link --from=engine-python /usr/local/lib/libpython${ACESTREAM_ENGINE_PYTHON_VERSION}.so.1.0 /usr/local/lib/libpython${ACESTREAM_ENGINE_PYTHON_VERSION}.so.1.0
# The auxiliary ldconfig cache records build-host inode/device IDs; it is not
# used by the runtime linker and would change this layer on every rebuild.
RUN ldconfig && rm -f /var/cache/ldconfig/aux-cache

COPY --link --from=acestream-installer /opt/acestream/ /opt/acestream/
# ARM flavors run the official Android engine payload against a minimal Android 9
# bionic userland; its ELF interpreter path is hard-coded to /system/bin/linker*.
# The directory is empty for the native x86_64 engine.
COPY --link --from=acestream-installer /opt/acestream-system/ /system/
COPY --link --chmod=755 docker/scripts/start-check-engine /opt/acestream/start-check-engine
COPY --link --chmod=755 docker/scripts/start-playback-engine /opt/acestream/start-playback-engine
RUN mkdir -p /var/lib/acestream /var/lib/acestream-check /data

# The same start command works for every platform: on x86_64 start-engine is
# upstream's wrapper; on ARM it is docker/scripts/acestream-android/start-engine
# (which sets its own PYTHONPATH and keeps state under ACESTREAM_HOME).
ENV IMAGE_HAS_ACESTREAM=true \
    ACESTREAM_BINARY_PATH=/opt/acestream/bin/acestreamengine \
    ACESTREAM_HOME=/var/lib/acestream \
    ACESTREAM_BIND_ALL=true \
    ACESTREAM_START_COMMAND="exec /opt/acestream/start-playback-engine"


FROM scraper AS scraper-acexy

ARG ACEXY_BINARY_NAME=acexy

COPY --link --from=acexy-builder /out/${ACEXY_BINARY_NAME} /opt/acexy/bin/${ACEXY_BINARY_NAME}

ENV IMAGE_HAS_ACEXY=true \
    ACEXY_BINARY_PATH=/opt/acexy/bin/${ACEXY_BINARY_NAME} \
    ACEXY_START_COMMAND=/opt/acexy/bin/${ACEXY_BINARY_NAME}


FROM scraper-acestream AS scraper-acestream-acexy

ARG ACEXY_BINARY_NAME=acexy

COPY --link --from=acexy-builder /out/${ACEXY_BINARY_NAME} /opt/acexy/bin/${ACEXY_BINARY_NAME}

ENV IMAGE_HAS_ACEXY=true \
    ACEXY_BINARY_PATH=/opt/acexy/bin/${ACEXY_BINARY_NAME} \
    ACEXY_START_COMMAND=/opt/acexy/bin/${ACEXY_BINARY_NAME}
