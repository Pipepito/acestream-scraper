/* AceStream Scraper — Docker command builder.
 *
 * Facts (flavors, ports, volumes, notes) come from builder/runtime-options.json.
 * This file holds the wiring: which options appear for which choices, and how
 * the docker run / compose output is assembled. When the runtime contract
 * changes, edit the JSON first; touch this file only when a *rule* changes
 * (e.g. a new feature toggle or a new dependency between options).
 */
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const el = (tag, attrs = {}, children = []) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'html') node.innerHTML = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (value === true) node.setAttribute(key, '');
      else if (value !== false && value != null) node.setAttribute(key, value);
    }
    for (const child of children) if (child) node.append(child);
    return node;
  };

  const CHANNELS = [
    { id: 'release', label: 'Latest release', hint: 'recommended' },
    { id: 'develop', label: 'Pre-release (develop)', hint: 'for testing' },
    { id: 'version', label: 'Specific version', hint: '' }
  ];

  let data = null;

  const state = {
    flavor: null,
    platform: 'amd64',
    channel: 'release',
    version: '',
    engine: true,
    acexy: true,
    warp: false,
    warpDnsOnly: false,
    xdpDns: false,
    zeronet: false,
    zeronetEmbedded: true,
    zeronetUrl: '',
    ipfs: false,
    ipfsEmbedded: true,
    ipfsGatewayUrl: '',
    extEngineHost: '',
    extEnginePort: 6878,
    ports: {},    // id -> { enabled, host }
    volumes: {},  // id -> { enabled, source }
    runtimeSettings: {}, // id -> user-selected value
    containerName: 'acestream-scraper',
    restart: 'unless-stopped'
  };

  // ---------------------------------------------------------------------------
  // Derived facts about the current selection.
  // ---------------------------------------------------------------------------
  function derive() {
    const flavor = data.flavors.find((f) => f.id === state.flavor) || data.flavors[0];
    const platform = data.platforms.find((p) => p.id === state.platform) || data.platforms[0];
    const outpace = flavor.features.includes('outpace');
    const imageHasEngine = outpace || flavor.features.includes('acestream');
    const imageHasAcexy = flavor.features.includes('acexy');
    const engineOn = imageHasEngine && state.engine;
    const checkEngineOn = engineOn && state.runtimeSettings.dedicatedCheckEngine === true;
    const acexyOn = imageHasAcexy && state.acexy;
    const warpOn = platform.warpAvailable && state.warp;
    // Older releases do not understand this option and would start a tunnel.
    const warpDnsOnly = warpOn && state.channel === 'develop' && state.warpDnsOnly;
    const needsExternalEngine = acexyOn && !engineOn;
    const ipfsEmbeddedOn = state.ipfs && state.ipfsEmbedded && platform.ipfsAvailable;
    const ipfsExternalOn = state.ipfs && !ipfsEmbeddedOn;
    const zeronetEmbeddedOn = state.zeronet && state.zeronetEmbedded && platform.zeronetAvailable;
    const zeronetExternalOn = state.zeronet && !zeronetEmbeddedOn;

    const activePorts = data.ports.filter((p) => {
      if (p.id === 'web') return true;
      if (p.id === 'acexy') return acexyOn;
      if (p.id === 'engineApi' || p.id === 'p2p') return engineOn;
      if (p.id === 'ipfsSwarm' || p.id === 'ipfsGateway') return ipfsEmbeddedOn;
      if (p.id === 'zeronetUi' || p.id === 'zeronetFileserver') return zeronetEmbeddedOn;
      return false;
    });
    const activeVolumes = data.volumes.filter((v) => {
      if (v.id === 'config' || v.id === 'playerHls') return true;
      if (v.id === 'recordings') return Boolean(String(state.runtimeSettings.recordingsDir || '').trim());
      if (v.id === 'outpaceState') return outpace && engineOn;
      if (v.id === 'outpaceCheckState') return outpace && checkEngineOn;
      if (v.id === 'engineCache') return engineOn && !outpace && platform.id === 'amd64';
      if (v.id === 'engineState') return engineOn && !outpace && platform.id !== 'amd64';
      if (v.id === 'checkEngineState') return checkEngineOn && !outpace;
      if (v.id === 'ipfsRepo') return ipfsEmbeddedOn;
      if (v.id === 'zeronetData') return zeronetEmbeddedOn;
      return false;
    });

    return { flavor, platform, outpace, imageHasEngine, imageHasAcexy, engineOn, checkEngineOn, acexyOn, warpOn, warpDnsOnly, needsExternalEngine, ipfsEmbeddedOn, ipfsExternalOn, zeronetEmbeddedOn, zeronetExternalOn, activePorts, activeVolumes };
  }

  function valueAtPath(path) {
    return path.split('.').reduce((value, key) => value && value[key], data);
  }

  function settingApplies(setting, d) {
    if (setting.appliesWhen === 'always') return true;
    if (setting.appliesWhen === 'engineOn') return d.engineOn;
    if (setting.appliesWhen === 'externalCheckerAvailable') return !d.checkEngineOn;
    if (setting.appliesWhen === 'zeronetEmbeddedOn') return d.zeronetEmbeddedOn;
    if (setting.appliesWhen === 'zeronetUiPublished') {
      return d.zeronetEmbeddedOn && !!state.ports.zeronetUi?.enabled;
    }
    if (setting.appliesWhen === 'ipfsEmbeddedOn') return d.ipfsEmbeddedOn;
    if (setting.appliesWhen === 'warpOn') return d.warpOn;
    return false;
  }

  function activeRuntimeSettings(d) {
    return data.runtimeSettings.filter((setting) => settingApplies(setting, d));
  }

  function validRuntimeNumber(setting, value) {
    if (String(value).trim() === '') return null;
    const number = Number(value);
    if (!Number.isFinite(number)) return null;
    if (setting.integer && !Number.isInteger(number)) return null;
    if (setting.min != null && number < setting.min) return null;
    if (setting.max != null && number > setting.max) return null;
    return number;
  }

  function validPublicOrigin(value) {
    try {
      const parsed = new URL(value);
      return ['http:', 'https:'].includes(parsed.protocol) && !!parsed.hostname && parsed.pathname === '/' &&
        !parsed.search && !parsed.hash && !parsed.username && !parsed.password;
    } catch (_) {
      return false;
    }
  }

  function imageTag(flavor) {
    if (state.channel === 'develop') return flavor.developTag;
    if (state.channel === 'version') {
      let v = state.version.trim();
      if (!v) return flavor.versionTagPattern;
      if (/^\d/.test(v)) v = 'v' + v;
      return flavor.versionTagPattern.replace('vX.Y.Z', v);
    }
    return flavor.releaseTag;
  }

  function validPort(value) {
    const n = Number(value);
    return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
  }

  function safeName(name) {
    return /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name) ? name : null;
  }

  // ---------------------------------------------------------------------------
  // Output assembly.
  // ---------------------------------------------------------------------------
  function envEntries(d) {
    const env = [];
    if (d.engineOn || d.outpace) env.push(['ENABLE_ACESTREAM_ENGINE', String(d.engineOn)]);
    if (d.acexyOn) env.push(['ENABLE_ACEXY', 'true']);
    if (d.needsExternalEngine) {
      env.push(['ACEXY_HOST', state.extEngineHost.trim() || '<engine-host>']);
      env.push(['ACEXY_PORT', String(validPort(state.extEnginePort) || 6878)]);
    }
    if (d.warpOn) {
      env.push(['ENABLE_WARP', 'true']);
      env.push(['WARP_ENABLE_NAT', 'true']);
      if (d.warpDnsOnly) env.push(['WARP_DNS_ONLY', 'true']);
    }
    if (d.zeronetEmbeddedOn) env.push(['ENABLE_ZERONET', 'true']);
    if (d.zeronetExternalOn) env.push(['ZERONET_URL', state.zeronetUrl.trim() || data.zeronet.defaultUrl]);
    if (d.ipfsEmbeddedOn) env.push(['ENABLE_IPFS', 'true']);
    if (d.ipfsExternalOn) env.push(['IPFS_GATEWAY_URL', state.ipfsGatewayUrl.trim() || data.ipfs.defaultGatewayUrl]);
    for (const setting of activeRuntimeSettings(d)) {
      const value = state.runtimeSettings[setting.id];
      if (setting.type === 'boolean') {
        if (value !== setting.default || (d.outpace && setting.id === 'engineBindAll')) env.push([setting.env, String(value)]);
      } else if (setting.type === 'number') {
        const number = validRuntimeNumber(setting, value);
        if (number != null) env.push([setting.env, String(number)]);
      } else if (String(value || '').trim()) {
        const text = String(value).trim();
        if (setting.id !== 'publicBaseUrl' || validPublicOrigin(text)) env.push([setting.env, text]);
      }
    }
    return env;
  }

  function shellQuote(value) {
    const text = String(value);
    if (/^[a-zA-Z0-9_./:@,+-]+$/.test(text)) return text;
    return `'${text.replace(/'/g, `'\\''`)}'`;
  }

  function yamlQuote(value) {
    return JSON.stringify(String(value));
  }

  function portEntries(d) {
    const out = [];
    for (const p of d.activePorts) {
      const s = state.ports[p.id];
      if (!s || !s.enabled) continue;
      const host = validPort(s.host) || p.defaultHost;
      for (const proto of p.protocols) {
        // hostAddress pins a mapping to one host address. The web port uses it
        // (see runtime-options.json): an unaddressed publish also listens on
        // [::], and docker-proxy then rewrites every IPv6 client to the bridge
        // gateway, which defeats the tuner routes' network check.
        out.push({ address: p.hostAddress ? p.hostAddress + ':' : '', host, container: p.container, proto, label: p.label });
      }
    }
    return out;
  }

  function volumeTarget(v) {
    if (v.id === 'recordings') return String(state.runtimeSettings.recordingsDir || '').trim() || v.target;
    if (v.id === 'playerHls') return String(state.runtimeSettings.playerHlsDir || '').trim() || v.target;
    return v.target;
  }

  function volumeEntries(d) {
    const out = [];
    for (const v of d.activeVolumes) {
      const s = state.volumes[v.id];
      if (!s || !s.enabled) continue;
      const source = (s.source || '').trim() || v.defaultSource;
      out.push({ source, target: volumeTarget(v), label: v.label });
    }
    return out;
  }

  function usesHostGateway(d) {
    if (d.needsExternalEngine && state.extEngineHost.trim() === 'host.docker.internal') return true;
    if (activeRuntimeSettings(d).some((setting) => ['ACE_ENGINE_URL', 'ACE_CHECK_ENGINE_URL'].includes(setting.env) && String(state.runtimeSettings[setting.id] || '').includes('host.docker.internal'))) return true;
    if (d.zeronetExternalOn && (state.zeronetUrl.trim() || data.zeronet.defaultUrl).includes('host.docker.internal')) return true;
    return d.ipfsExternalOn && (state.ipfsGatewayUrl.trim() || data.ipfs.defaultGatewayUrl).includes('host.docker.internal');
  }

  function runVolumeFlag(source, target) {
    // docker run needs an absolute path for bind mounts (quoted, like the wiki
    // examples); named volumes are passed through as-is.
    if (source.startsWith('./')) return `"\${PWD}/${source.slice(2)}:${target}"`;
    if (source === '.') return `"\${PWD}:${target}"`;
    if (source.startsWith('/') || source.startsWith('~')) return `"${source}:${target}"`;
    return `${source}:${target}`;
  }

  function buildRunCommand(d) {
    const image = `${data.image}:${imageTag(d.flavor)}`;
    const lines = [`docker pull ${image}`, '', 'docker run -d \\'];
    const name = safeName(state.containerName.trim()) || 'acestream-scraper';
    lines.push(`  --name ${name} \\`);
    if (state.restart !== 'no') lines.push(`  --restart ${state.restart} \\`);
    if (state.xdpDns) lines.push(`  --dns=${shellQuote(data.xdpDns.address)} \\`);
    if (d.warpOn) {
      lines.push('  --cap-add NET_ADMIN \\');
      if (!d.warpDnsOnly) {
        if (state.channel !== 'develop') lines.push('  --cap-add SYS_ADMIN \\');
        lines.push('  --device /dev/net/tun:/dev/net/tun \\');
      }
    }
    if (usesHostGateway(d)) lines.push('  --add-host host.docker.internal:host-gateway \\');
    for (const [k, v] of envEntries(d)) lines.push(`  -e ${k}=${shellQuote(v)} \\`);
    for (const p of portEntries(d)) {
      const suffix = p.proto === 'udp' ? '/udp' : '';
      lines.push(`  -p ${p.address}${p.host}:${p.container}${suffix} \\`);
    }
    for (const v of volumeEntries(d)) lines.push(`  -v ${runVolumeFlag(v.source, v.target)} \\`);
    lines.push(`  ${image}`);
    return lines.join('\n');
  }

  function buildCompose(d) {
    const image = `${data.image}:${imageTag(d.flavor)}`;
    const name = safeName(state.containerName.trim()) || 'acestream-scraper';
    const lines = ['services:', `  ${name}:`, `    image: ${image}`, `    container_name: ${name}`];
    if (state.restart !== 'no') lines.push(`    restart: ${state.restart}`);

    if (state.xdpDns) {
      lines.push('    dns:');
      lines.push(`      - ${yamlQuote(data.xdpDns.address)}`);
    }

    const ports = portEntries(d);
    if (ports.length) {
      lines.push('    ports:');
      for (const p of ports) {
        const suffix = p.proto === 'udp' ? '/udp' : '';
        const mapping = `"${p.address}${p.host}:${p.container}${suffix}"`;
        lines.push(`      - ${mapping.padEnd(20)} # ${p.label}${p.proto === 'udp' ? ' (UDP)' : ''}`);
      }
    }

    const env = [];
    // Compose documents intent: list every toggle the image knows about explicitly.
    if (d.imageHasEngine) env.push(['ENABLE_ACESTREAM_ENGINE', d.engineOn ? 'true' : 'false']);
    if (d.imageHasAcexy) env.push(['ENABLE_ACEXY', d.acexyOn ? 'true' : 'false']);
    if (d.platform.warpAvailable) env.push(['ENABLE_WARP', d.warpOn ? 'true' : 'false']);
    if (d.platform.zeronetAvailable) env.push(['ENABLE_ZERONET', d.zeronetEmbeddedOn ? 'true' : 'false']);
    if (d.platform.ipfsAvailable) env.push(['ENABLE_IPFS', d.ipfsEmbeddedOn ? 'true' : 'false']);
    for (const [k, v] of envEntries(d)) {
      if (!env.some((e) => e[0] === k)) env.push([k, v]);
    }
    if (env.length) {
      lines.push('    environment:');
      for (const [k, v] of env) lines.push(`      - ${yamlQuote(`${k}=${v}`)}`);
    }

    const volumes = volumeEntries(d);
    if (volumes.length) {
      lines.push('    volumes:');
      for (const v of volumes) lines.push(`      - ${v.source}:${v.target}`);
    }
    if (d.warpOn) {
      lines.push('    cap_add:');
      lines.push('      - NET_ADMIN');
      if (!d.warpDnsOnly) {
        if (state.channel !== 'develop') lines.push('      - SYS_ADMIN');
        lines.push('    devices:');
        lines.push('      - /dev/net/tun:/dev/net/tun');
      }
    }
    if (usesHostGateway(d)) {
      lines.push('    extra_hosts:');
      lines.push('      - "host.docker.internal:host-gateway"');
    }
    const named = volumes.filter((v) => !/^[./~]/.test(v.source));
    if (named.length) {
      lines.push('');
      lines.push('volumes:');
      for (const v of named) lines.push(`  ${v.source}:`);
    }
    return lines.join('\n');
  }

  function collectWarnings(d) {
    const notes = data.notes;
    const out = [];
    if (state.xdpDns && d.warpOn) out.push(['info', data.xdpDns.warpNote]);
    if (d.checkEngineOn) {
      out.push(['info', 'The bundled checker uses its own state folder and internal ports 6880, 6881, 62063 and 8622. Keep its folder separate from playback. No checker ports need publishing.']);
      if (String(state.runtimeSettings.externalCheckEngine || '').trim()) {
        out.push(['info', 'The external checking address is left out while the bundled checker is enabled. Turn off the separate engine to use the external address.']);
      }
    }
    if (state.channel === 'develop') {
      out.push(['info', notes.developChannel]);
      out.push(['info', notes.runtimeConfiguration]);
    }
    if (state.channel === 'version' && !state.version.trim()) {
      out.push(['error', 'Enter the version to pin (for example v2.0.0). Release tags are listed on Docker Hub.']);
    }
    for (const setting of activeRuntimeSettings(d)) {
      const value = state.runtimeSettings[setting.id];
      if (setting.type === 'number' && String(value).trim() && validRuntimeNumber(setting, value) == null) {
        const range = setting.min != null ? ` of ${setting.min} or more` : '';
        const kind = setting.integer ? 'a whole number' : 'a number';
        out.push(['error', `${setting.label} must be ${kind}${range}. The invalid value is left out of the command.`]);
      }
    }
    const recordingsDir = String(state.runtimeSettings.recordingsDir || '').trim();
    if (recordingsDir) {
      const playerDir = String(state.runtimeSettings.playerHlsDir || '').trim() || data.player.hlsDirDefault;
      if (!recordingsDir.startsWith('/') || recordingsDir === '/' || /[\n\r:]/.test(recordingsDir)) {
        out.push(['error', 'Recording folder must be an absolute container directory, for example /recordings.']);
      }
      if (recordingsDir.replace(/\/+$/, '') === playerDir.replace(/\/+$/, '')) {
        out.push(['error', 'Recording storage must be separate from the player temporary folder.']);
      }
      if (!state.volumes.recordings.enabled) {
        out.push(['warn', 'Recording storage has no persistent mount. Enable the Recordings folder mapping before enabling recordings in Settings.']);
      }
      out.push(['info', 'Create the recording host folder with write permission for the application. Enable recordings and set capacity, space limits and retention in Settings → Automation.']);
    }
    const publicBaseUrl = String(state.runtimeSettings.publicBaseUrl || '').trim();
    if (publicBaseUrl && !validPublicOrigin(publicBaseUrl)) {
      out.push(['error', 'Public address must be an http:// or https:// origin without a path, query, fragment or credentials. It is left out of the command until corrected.']);
    }
    if (String(state.runtimeSettings.tunerNetworks || '').trim() === '*') {
      out.push(['warn', 'Tuner-allowed networks is set to *: anyone who can reach the web port can use the token-free tuner and relay routes.']);
    }
    if (String(state.runtimeSettings.forwardedAllowIps || '').trim() === '*') {
      out.push(['warn', 'Trusted reverse proxies is set to *: any peer can supply forwarded client and host headers.']);
    }
    if (!d.imageHasEngine) {
      out.push(['info', 'This flavor has no AceStream engine. ' + notes.externalEngineSettings]);
    } else if (!d.engineOn) {
      out.push(['info', 'The engine is installed but will not start. ' + notes.externalEngineSettings]);
    }
    if (d.needsExternalEngine) {
      const host = state.extEngineHost.trim();
      if (!host || /^(localhost|127\.0\.0\.1)$/i.test(host)) {
        out.push(['error', 'Enter the address of your external AceStream engine. ' + notes.acexyExternalEngine]);
      }
    }
    if (d.engineOn && !d.outpace && d.platform.id === 'armv7') out.push(['warn', notes.armv7Experimental]);
    if (d.engineOn && !d.outpace && d.platform.id !== 'amd64') out.push(['info', notes.armPageSize]);
    if (d.warpOn) out.push(['info', (d.warpDnsOnly ? notes.warpDnsCaps : state.channel === 'develop' ? notes.warpTunnelCaps : notes.warpCaps) + ' Required flags are included below.']);
    const engineApi = data.ports.find((p) => p.id === 'engineApi');
    if (d.engineOn && engineApi && state.ports.engineApi && state.ports.engineApi.enabled) {
      out.push(['warn', engineApi.securityNote]);
      out.push(['info', state.runtimeSettings.engineBindAll === false
        ? 'The engine address filter is enabled. For VPN or Docker clients that cannot connect, turn on “Accept engine clients from any address” in Advanced settings.'
        : 'The engine accepts clients from any address by default (ACESTREAM_BIND_ALL=true). Publishing this port allows remote clients. A mapping of 0.0.0.0:6878:6878 makes the all-IPv4 binding explicit; 127.0.0.1:6878:6878 restricts it to this host.']);
    }
    if (state.volumes.config && !state.volumes.config.enabled) {
      out.push(['warn', 'Without the configuration folder your channels and settings are lost whenever the container is replaced.']);
    }
    if (d.engineOn && !d.outpace && d.platform.id !== 'amd64' && state.volumes.engineState && !state.volumes.engineState.enabled) {
      out.push(['info', 'Without the engine state folder the ARM engine rebuilds its cache and device id on every container replacement.']);
    }
    for (const v of d.activeVolumes.filter((v) => v.id === 'engineCache' || v.id === 'playerHls')) {
      if (!state.volumes[v.id].enabled) out.push(['info', v.label + ': without a host folder or RAM storage, cache files use the container writable layer.']);
    }
    if (d.zeronetEmbeddedOn && state.volumes.zeronetData && !state.volumes.zeronetData.enabled) {
      out.push(['info', 'Without the ZeroNet state folder the node re-downloads its sites on every container replacement.']);
    }
    const zeronetUi = data.ports.find((p) => p.id === 'zeronetUi');
    if (d.zeronetEmbeddedOn && zeronetUi && state.ports.zeronetUi && state.ports.zeronetUi.enabled) {
      const uiHost = String(state.runtimeSettings.zeronetUiHost || '').trim();
      out.push(['warn', zeronetUi.securityNote + (uiHost ? '' : ' Add the hostnames that should be accepted under Advanced settings.')]);
    }
    if (d.ipfsEmbeddedOn && state.volumes.ipfsRepo && !state.volumes.ipfsRepo.enabled) {
      out.push(['info', 'Without the IPFS repository folder the node re-initializes with a new identity on every container replacement.']);
    }
    const ipfsGateway = data.ports.find((p) => p.id === 'ipfsGateway');
    if (d.ipfsEmbeddedOn && ipfsGateway && state.ports.ipfsGateway && state.ports.ipfsGateway.enabled) {
      out.push(['info', ipfsGateway.securityNote]);
    }
    if (state.containerName.trim() && !safeName(state.containerName.trim())) {
      out.push(['warn', 'Container names may only contain letters, digits, "_", "." and "-"; using acestream-scraper instead.']);
    }
    const seen = new Map();
    for (const p of portEntries(d)) {
      const key = `${p.host}/${p.proto}`;
      if (seen.has(key) && seen.get(key) !== p.container) {
        out.push(['error', `Host port ${p.host} is used twice — give each service its own host port.`]);
        break;
      }
      seen.set(key, p.container);
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Rendering.
  // ---------------------------------------------------------------------------
  function renderFlavors() {
    const box = $('#flavor-options');
    box.replaceChildren();
    for (const f of data.flavors) {
      const input = el('input', { type: 'radio', name: 'flavor', value: f.id, checked: f.id === state.flavor });
      input.addEventListener('change', () => {
        if (state.flavor !== f.id && (state.flavor === 'scraper-outpace' || f.id === 'scraper-outpace')) {
          state.runtimeSettings.engineBindAll = !f.features.includes('outpace');
        }
        state.flavor = f.id;
        update();
      });
      const meta = el('div', { class: 'card-meta' }, [
        f.recommended ? el('span', { class: 'chip chip-accent', text: 'Recommended' }) : null,
        f.features.includes('acestream') ? el('span', { class: 'chip', text: 'AceStream engine' }) : null,
        f.features.includes('acexy') ? el('span', { class: 'chip', text: 'Acexy proxy' }) : null,
        el('span', { class: 'chip chip-mono', text: ':' + imageTag(f), 'data-tag-for': f.id })
      ]);
      box.append(el('label', { class: 'card' + (f.id === state.flavor ? ' selected' : '') }, [
        input,
        el('div', { class: 'card-title', text: f.label }),
        el('p', { class: 'card-summary', text: f.summary }),
        meta
      ]));
    }
  }

  function renderPlatforms() {
    const box = $('#platform-options');
    box.replaceChildren();
    const selectedFlavor = data.flavors.find((f) => f.id === state.flavor) || data.flavors[0];
    const imageHasEngine = selectedFlavor.features.includes('acestream');
    for (const p of data.platforms) {
      const input = el('input', { type: 'radio', name: 'platform', value: p.id, checked: p.id === state.platform });
      input.addEventListener('change', () => { state.platform = p.id; update(); });
      const chips = [];
      chips.push(el('span', { class: 'chip', text: `Outpace ${data.outpaceVersion}${selectedFlavor.features.includes('outpace') ? '' : ' CLI'}` }));
      if (imageHasEngine) chips.push(el('span', { class: 'chip', text: p.engine }));
      if (imageHasEngine && p.engineSupport === 'experimental') chips.push(el('span', { class: 'chip chip-warm', text: 'Engine: experimental' }));
      if (p.warpAvailable) chips.push(el('span', { class: 'chip', text: 'WARP' }));
      if (p.ipfsAvailable) chips.push(el('span', { class: 'chip', text: 'Embedded IPFS' }));
      if (p.zeronetAvailable) chips.push(el('span', { class: 'chip', text: 'Embedded ZeroNet' }));
      box.append(el('label', { class: 'card' + (p.id === state.platform ? ' selected' : '') }, [
        input,
        el('div', { class: 'card-title', text: p.label }),
        el('p', { class: 'card-summary', text: p.summary }),
        el('div', { class: 'card-meta' }, chips)
      ]));
    }
  }

  function renderChannels() {
    const box = $('#channel-options');
    box.replaceChildren();
    for (const c of CHANNELS) {
      const input = el('input', { type: 'radio', name: 'channel', value: c.id, checked: c.id === state.channel });
      input.addEventListener('change', () => { state.channel = c.id; update(); });
      box.append(el('label', { class: 'pill' + (c.id === state.channel ? ' selected' : '') }, [
        input, el('span', { text: c.label }), c.hint ? el('span', { class: 'optional', text: `(${c.hint})` }) : null
      ]));
    }
  }

  function toggleRow(id, title, desc, checked, onChange, disabled) {
    const input = el('input', { type: 'checkbox', id: `toggle-${id}`, checked, disabled: !!disabled });
    input.addEventListener('change', () => { onChange(input.checked); update(); });
    return el('label', { class: 'toggle' + (disabled ? ' disabled' : ''), for: `toggle-${id}` }, [
      input,
      el('span', { class: 'switch', 'aria-hidden': 'true' }),
      el('span', {}, [el('span', { class: 'toggle-title', text: title }), el('p', { class: 'toggle-desc', text: desc })])
    ]);
  }

  function renderFeatures(d) {
    const box = $('#feature-toggles');
    box.replaceChildren();
    const included = ['web app'];
    if (d.imageHasEngine) included.push(d.outpace ? 'Outpace engine' : 'AceStream engine');
    if (d.imageHasAcexy) included.push('Acexy proxy');
    const available = [];
    if (d.platform.warpAvailable) available.push('WARP');
    if (d.platform.ipfsAvailable) available.push('embedded IPFS');
    if (d.platform.zeronetAvailable) available.push('embedded ZeroNet');
    const externalOnly = [];
    if (!d.platform.ipfsAvailable) externalOnly.push('IPFS');
    if (!d.platform.zeronetAvailable) externalOnly.push('ZeroNet');
    const summary = [`${d.flavor.label} on ${d.platform.label} includes ${included.join(', ')}.`];
    if (available.length) summary.push(`Available add-ons: ${available.join(', ')}.`);
    if (externalOnly.length) summary.push(`${externalOnly.join(' and ')} use an external service on this platform.`);
    $('#selection-summary').textContent = summary.join(' ');

    const list = el('div', { class: 'toggle-list' });
    if (d.imageHasEngine) {
      list.append(toggleRow('engine', d.outpace ? 'Run Outpace in this container' : 'Run the AceStream engine in this container',
        `Starts the bundled engine (${d.outpace ? 'Outpace ' + data.outpaceVersion : d.platform.engine}). Turn off if you already run an engine elsewhere.`,
        state.engine, (v) => { state.engine = v; }));
    }
    if (d.imageHasAcexy) {
      list.append(toggleRow('acexy', 'Run the Acexy proxy',
        'Serves streams to your players over plain HTTP and handles engine sessions for you.',
        state.acexy, (v) => { state.acexy = v; }));
    }
    if (d.platform.warpAvailable) {
      list.append(toggleRow('warp', 'Enable Cloudflare WARP',
        'Use encrypted DNS or route container traffic through Cloudflare. The command includes the permissions for your selected mode.',
        state.warp, (v) => { state.warp = v; }));
      if (d.warpOn) {
        list.append(toggleRow('warp-dns-only', 'DNS only (no traffic tunnel)',
          state.channel === 'develop' ? data.notes.warpDnsCaps : 'Available in Pre-release (develop). This release selection uses full tunneling.',
          d.warpDnsOnly, (v) => { state.warpDnsOnly = v; }, state.channel !== 'develop'));
        list.append(el('p', { class: 'field-help', text: d.warpDnsOnly ? data.notes.warpDnsCaps : state.channel === 'develop' ? data.notes.warpTunnelCaps : data.notes.warpCaps }));
      }
    }
    list.append(toggleRow('xdp-dns', data.xdpDns.label, data.xdpDns.description,
      state.xdpDns, (v) => { state.xdpDns = v; }));
    list.append(toggleRow('zeronet', 'Scrape ZeroNet sources',
      d.platform.zeronetAvailable ? data.zeronet.description : data.notes.zeronetArm,
      state.zeronet, (v) => { state.zeronet = v; }));
    if (state.zeronet && d.platform.zeronetAvailable) {
      list.append(toggleRow('zeronet-embedded', 'Run the bundled ZeroNet node in this container',
        data.zeronet.embeddedDescription,
        state.zeronetEmbedded, (v) => { state.zeronetEmbedded = v; }));
    }
    list.append(toggleRow('ipfs', 'Scrape IPFS sources',
      d.platform.ipfsAvailable ? data.ipfs.description : data.notes.ipfsArmv7,
      state.ipfs, (v) => { state.ipfs = v; }));
    if (state.ipfs && d.platform.ipfsAvailable) {
      list.append(toggleRow('ipfs-embedded', 'Run the embedded IPFS node in this container',
        data.ipfs.embeddedDescription,
        state.ipfsEmbedded, (v) => { state.ipfsEmbedded = v; }));
    }
    box.append(list);

    const ext = $('#external-engine-fields');
    ext.hidden = !d.needsExternalEngine;
    $('#external-engine-hint').textContent = data.notes.acexyExternalEngine;

    const zn = $('#zeronet-fields');
    zn.hidden = !d.zeronetExternalOn;
    $('#zeronet-hint').textContent = 'Address of the external ZeroNet service. Use host.docker.internal to reach a service on the Docker host.';
    if (!$('#zeronet-url').value) $('#zeronet-url').value = state.zeronetUrl || data.zeronet.defaultUrl;

    const ipfs = $('#ipfs-fields');
    ipfs.hidden = !d.ipfsExternalOn;
    $('#ipfs-hint').textContent = 'Address of the external IPFS gateway. Use host.docker.internal to reach a node on the Docker host (Kubo’s default gateway port is 8080).';
    if (!$('#ipfs-gateway-url').value) $('#ipfs-gateway-url').value = state.ipfsGatewayUrl || data.ipfs.defaultGatewayUrl;
  }

  function mapRow(kind, item, s, editor) {
    const required = kind === 'port' && item.id === 'web';
    const cb = el('input', { type: 'checkbox', id: `${kind}-${item.id}`, checked: s.enabled, disabled: required,
      'aria-label': `${required ? 'Required: ' : ''}${item.label}` });
    cb.addEventListener('change', () => { s.enabled = cb.checked; update(); });
    const title = el('div', { class: 'map-title' }, [
      el('label', { for: `${kind}-${item.id}`, text: item.label }),
      required ? el('span', { class: 'chip chip-accent', text: 'Required' }) : null,
      kind === 'port' && item.protocols.includes('udp') ? el('span', { class: 'chip', text: 'TCP + UDP' }) : null
    ]);
    return el('div', { class: 'map-row' + (s.enabled ? '' : ' off') }, [
      cb,
      el('div', {}, [title, el('p', { class: 'map-desc', text: item.description }), editor])
    ]);
  }

  function renderPorts(d) {
    const box = $('#port-rows');
    box.replaceChildren();
    const list = el('div', { class: 'row-list' });
    for (const p of d.activePorts) {
      const s = state.ports[p.id];
      const input = el('input', { type: 'number', class: 'mono', min: 1, max: 65535, value: s.host,
        'aria-label': `Host port for ${p.label}`, disabled: !s.enabled });
      input.addEventListener('input', () => { s.host = input.value; updateOutput(); });
      const editor = el('div', { class: 'map-edit' }, [
        el('span', { text: 'Host port' }), input,
        el('span', { class: 'arrow', 'aria-hidden': 'true', text: '→' }),
        el('span', { class: 'target', text: `container ${p.container}/${p.protocols.join('+')}` })
      ]);
      list.append(mapRow('port', p, s, editor));
    }
    box.append(list);
  }

  function renderVolumes(d) {
    const box = $('#volume-rows');
    box.replaceChildren();
    const list = el('div', { class: 'row-list' });
    for (const v of d.activeVolumes) {
      const s = state.volumes[v.id];
      const input = el('input', { type: 'text', class: 'mono wide', value: s.source, spellcheck: 'false',
        'aria-label': `Host folder or volume name for ${v.label}`, disabled: !s.enabled });
      input.addEventListener('input', () => { s.source = input.value; updateOutput(); });
      const editor = el('div', { class: 'map-edit' }, [
        el('span', { text: 'Host folder or volume' }), input,
        el('span', { class: 'arrow', 'aria-hidden': 'true', text: '→' }),
        el('span', { class: 'target', text: volumeTarget(v) })
      ]);
      list.append(mapRow('volume', v, s, editor));
    }
    box.append(list);
  }

  function runtimeSettingControl(setting) {
    const value = state.runtimeSettings[setting.id];
    const inputId = `setting-${setting.id}`;
    const envName = el('code', { class: 'env-name', text: setting.env });

    if (setting.type === 'boolean') {
      const input = el('input', { type: 'checkbox', id: inputId, checked: value });
      input.addEventListener('change', () => {
        state.runtimeSettings[setting.id] = input.checked;
        if (setting.id === 'dedicatedCheckEngine') {
          const d = derive();
          renderVolumes(d);
          renderRuntimeSettings(d);
          document.getElementById(inputId)?.focus();
        }
        updateOutput();
      });
      return el('label', { class: 'toggle setting-toggle', for: inputId }, [
        input,
        el('span', { class: 'switch', 'aria-hidden': 'true' }),
        el('span', {}, [
          el('span', { class: 'setting-title-row' }, [el('span', { class: 'toggle-title', text: setting.label }), envName]),
          el('p', { class: 'toggle-desc', text: setting.description })
        ])
      ]);
    }

    const attrs = {
      type: setting.type,
      id: inputId,
      value,
      placeholder: setting.placeholderFrom ? String(valueAtPath(setting.placeholderFrom)) : setting.placeholder,
      spellcheck: 'false',
      autocomplete: setting.type === 'password' ? 'new-password' : 'off'
    };
    if (setting.min != null) attrs.min = setting.min;
    if (setting.max != null) attrs.max = setting.max;
    if (setting.step != null) attrs.step = setting.step;
    const input = el('input', attrs);
    input.addEventListener('input', () => {
      state.runtimeSettings[setting.id] = input.value;
      if (setting.id === 'playerHlsDir' || setting.id === 'recordingsDir') renderVolumes(derive());
      updateOutput();
    });
    return el('div', { class: 'field runtime-field' }, [
      el('div', { class: 'setting-title-row' }, [el('label', { for: inputId, text: setting.label }), envName]),
      input,
      el('p', { class: 'hint', text: setting.description })
    ]);
  }

  function renderRuntimeSettings(d) {
    const box = $('#runtime-setting-groups');
    const openGroups = new Set(Array.from(box.querySelectorAll('details[open]')).map((node) => node.dataset.group));
    box.replaceChildren();
    const active = activeRuntimeSettings(d);
    for (const group of data.settingGroups) {
      const settings = active.filter((setting) => setting.group === group.id);
      if (!settings.length) continue;
      box.append(el('details', { class: 'setting-group', 'data-group': group.id, open: openGroups.has(group.id) }, [
        el('summary', { class: 'setting-group-summary' }, [
          el('span', { class: 'setting-group-copy' }, [
            el('span', { class: 'setting-group-title', text: group.label }),
            el('span', { class: 'setting-group-description', text: group.description })
          ]),
          el('span', { class: 'chip', text: `${settings.length} ${settings.length === 1 ? 'setting' : 'settings'}` })
        ]),
        el('div', { class: 'runtime-setting-grid' }, settings.map(runtimeSettingControl))
      ]));
    }
  }

  function renderWarnings(d) {
    const box = $('#warnings');
    box.replaceChildren();
    const icons = { info: 'i', warn: '!', error: '×' };
    for (const [level, text] of collectWarnings(d)) {
      box.append(el('p', { class: `warning-card warn-${level}`, role: level === 'error' ? 'alert' : null }, [
        el('span', { class: 'icon', 'aria-hidden': 'true', text: icons[level] }),
        el('span', { text: text })
      ]));
    }
  }

  function renderNextSteps(d) {
    const box = $('#next-steps');
    box.replaceChildren();
    const web = state.ports.web ? (validPort(state.ports.web.host) || 8000) : 8000;
    box.append(el('p', { html: data.notes.afterRun.replace('{webPort}', String(web)).replace(/^Then /, '<strong>Then</strong> ') }));
    box.append(el('p', { text: data.notes.publicBaseUrl }));
    if (d.acexyOn && state.ports.acexy && state.ports.acexy.enabled) {
      const acexyPort = validPort(state.ports.acexy.host) || 8080;
      box.append(el('p', { html: `<strong>Players:</strong> point them at <code>http://&lt;server-ip&gt;:${acexyPort}/ace/getstream?id=&lt;channel id&gt;</code> — the playlist in the web interface uses this base URL once you set it under Settings.` }));
    }
    box.append(el('p', { text: 'Starting Acexy does not select it for app playback. Enable Route playback through Acexy in Settings → Playback if you want browser and tuner sessions to use it. For a playlist with backup sources, choose TV channel relay (automatic failover) in Playlist → Manage link formats.' }));
    box.append(el('p', { html: `Help: <a href="${data.wikiUrl}/Usage">First-run walkthrough</a> · <a href="${data.wikiUrl}/Docker">Docker guide</a> · <a href="${data.wikiUrl}/Configuration">Configuration reference</a> · <a href="${data.wikiUrl}/Troubleshooting">Troubleshooting</a>.` }));
  }

  function updateOutput() {
    const d = derive();
    $('#run-output').textContent = buildRunCommand(d);
    $('#compose-output').textContent = buildCompose(d);
    renderWarnings(d);
    renderNextSteps(d);
    for (const f of data.flavors) {
      const chip = document.querySelector(`[data-tag-for="${f.id}"]`);
      if (chip) chip.textContent = ':' + imageTag(f);
    }
  }

  function update() {
    const d = derive();
    document.querySelectorAll('#flavor-options .card').forEach((c) => c.classList.toggle('selected', c.querySelector('input').checked));
    renderPlatforms();
    document.querySelectorAll('#channel-options .pill').forEach((c) => c.classList.toggle('selected', c.querySelector('input').checked));
    $('#version-field').hidden = state.channel !== 'version';
    renderFeatures(d);
    renderPorts(d);
    renderVolumes(d);
    renderRuntimeSettings(d);
    updateOutput();
  }

  // ---------------------------------------------------------------------------
  // Static wiring (inputs that exist in the HTML).
  // ---------------------------------------------------------------------------
  function bindStatic() {
    const bind = (sel, key, transform) => {
      const node = $(sel);
      node.addEventListener('input', () => { state[key] = transform ? transform(node.value) : node.value; updateOutput(); });
    };
    bind('#version-input', 'version');
    bind('#ext-engine-host', 'extEngineHost');
    bind('#ext-engine-port', 'extEnginePort');
    bind('#zeronet-url', 'zeronetUrl');
    bind('#ipfs-gateway-url', 'ipfsGatewayUrl');
    bind('#container-name', 'containerName');
    $('#restart-policy').addEventListener('change', (e) => { state.restart = e.target.value; updateOutput(); });

    const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
    const select = (tab) => {
      for (const t of tabs) {
        const active = t === tab;
        t.setAttribute('aria-selected', String(active));
        t.tabIndex = active ? 0 : -1;
        $('#' + t.getAttribute('aria-controls')).hidden = !active;
      }
      tab.focus();
    };
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => select(tab));
      tab.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const next = (i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
          select(tabs[next]);
        }
      });
    });

    document.querySelectorAll('.copy-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const text = $('#' + btn.dataset.copy).textContent;
        try {
          await navigator.clipboard.writeText(text);
        } catch (_) {
          const ta = el('textarea', { text });
          document.body.append(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        const original = btn.textContent;
        btn.textContent = 'Copied';
        btn.classList.add('done');
        setTimeout(() => { btn.textContent = original; btn.classList.remove('done'); }, 1500);
      });
    });
  }

  function init(json) {
    data = json;
    state.xdpDns = data.xdpDns.enabledByDefault;
    state.flavor = (data.flavors.find((f) => f.recommended) || data.flavors[0]).id;
    state.zeronetUrl = data.zeronet.defaultUrl;
    state.ipfsGatewayUrl = data.ipfs.defaultGatewayUrl;
    for (const setting of data.runtimeSettings) {
      state.runtimeSettings[setting.id] = setting.type === 'boolean' ? setting.default : '';
    }
    // The engine API, the IPFS gateway and the (unauthenticated) ZeroNet UI
    // work in-container without being published; keep them opt-in.
    for (const p of data.ports) state.ports[p.id] = { enabled: !['engineApi', 'ipfsGateway', 'zeronetUi'].includes(p.id), host: p.defaultHost };
    for (const v of data.volumes) state.volumes[v.id] = { enabled: true, source: v.defaultSource };
    renderFlavors();
    renderChannels();
    bindStatic();
    update();
    $('#app').hidden = false;
  }

  // This deployment-owned file changes only after a successful latest promotion.
  // Missing metadata (local previews or pre-cutover Pages) keeps the neutral hint.
  fetch('release-status.json', { cache: 'no-cache' })
    .then((r) => r.ok ? r.json() : null)
    .then((release) => {
      if (release && /^v\d+\.\d+\.\d+$/.test(release.version)) {
        $('#production-release').textContent = `Production (:latest): ${release.version}. Choose Latest release for production; Develop tracks pre-release changes for testing.`;
      }
    })
    .catch(() => {});

  fetch('builder/runtime-options.json', { cache: 'no-cache' })
    .then((r) => { if (!r.ok) throw new Error(r.statusText); return r.json(); })
    .then(init)
    .catch((err) => {
      console.error('Failed to load runtime-options.json', err);
      $('#load-error').hidden = false;
    });
})();
