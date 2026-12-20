import i18next from 'i18next';
import React from 'react';
import { ThemeProvider } from '@mui/material/styles';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import PublicAddress from '../pages/integrations/PublicAddress';
import WebPlayer from '../pages/integrations/WebPlayer';
import RemotePlayers from '../pages/integrations/RemotePlayers';
import MediaServers from '../pages/integrations/MediaServers';
import Telegram from '../pages/integrations/Telegram';
import { createAppTheme } from '../theme';
import { TestMemoryRouter } from '../testUtils/router';

jest.mock('../components/integrations/TelegramSection', () => function MockTelegramSection() { return <div>Telegram sources</div>; });

const mockPublicUrl = jest.fn();
const mockUpdatePublicBaseUrl = jest.fn();
const mockCapabilities = jest.fn();
const mockStreams = jest.fn();
const mockPlayers = jest.fn();
const mockStatus = jest.fn();
const mockDelete = jest.fn();
const mockCommand = jest.fn();
const mockTest = jest.fn();
const mockServers = jest.fn();
const mockServerStatus = jest.fn();
const mockCreateServer = jest.fn();
const mockUpdateServer = jest.fn();
const mockDeleteServer = jest.fn();
const mockTestServer = jest.fn();
const mockConnectServer = jest.fn();
const mockRefreshServer = jest.fn();
const mockDisconnectServer = jest.fn();
const mockTunerStatus = jest.fn();
const mockTunerSettings = jest.fn();
const mockUpdateTunerSettings = jest.fn();
const mockInvalidateQueries = jest.fn();
const mockTestSaved = jest.fn();

// The player card probes a saved player through the service (POST /{id}/test),
// not through the test mutation the dialog uses.
jest.mock('../services/remotePlayerService', () => {
  const actual = jest.requireActual('../services/remotePlayerService');
  return { ...actual, remotePlayerService: { ...actual.remotePlayerService, testSaved: (id: number) => mockTestSaved(id) } };
});

jest.mock('../hooks/useSystemServices', () => ({ usePublicUrl: () => mockPublicUrl(), PUBLIC_URL_QUERY_KEY: ['system', 'public-url'] }));
jest.mock('../services/configService', () => ({ configService: { updatePublicBaseUrl: (...a: unknown[]) => mockUpdatePublicBaseUrl(...a) } }));
jest.mock('../hooks/usePlayer', () => ({ usePlayerCapabilities: () => mockCapabilities(), useActiveStreams: () => mockStreams() }));
jest.mock('../hooks/useRemotePlayers', () => ({
  useRemotePlayers: () => mockPlayers(),
  useRemotePlayerStatus: (id: number) => mockStatus(id),
  useDeleteRemotePlayer: () => ({ mutateAsync: mockDelete, isPending: false }),
  useRemotePlayerCommand: () => ({ mutateAsync: mockCommand, isPending: false }),
  useCreateRemotePlayer: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useUpdateRemotePlayer: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useTestRemotePlayer: () => ({ mutateAsync: mockTest, isPending: false }),
  useScanRemotePlayers: () => ({ mutateAsync: jest.fn(), isPending: false, data: undefined }),
  useScanDefault: () => ({ data: { cidr: '192.168.1.0/24', hint: '' } }),
  usePlayOnRemotePlayer: () => ({ mutateAsync: jest.fn(), isPending: false }),
}));
jest.mock('../hooks/useMediaServers', () => ({
  MEDIA_SERVERS_QUERY_KEY: ['media-servers'],
  useMediaServers: () => mockServers(),
  useMediaServerStatus: (id: number) => mockServerStatus(id),
  useCreateMediaServer: () => ({ mutateAsync: mockCreateServer, isPending: false }),
  useUpdateMediaServer: () => ({ mutateAsync: mockUpdateServer, isPending: false }),
  useDeleteMediaServer: () => ({ mutateAsync: mockDeleteServer, isPending: false }),
  useTestMediaServer: () => ({ mutateAsync: mockTestServer, isPending: false }),
  useConnectMediaServer: () => ({ mutateAsync: mockConnectServer, isPending: false }),
  useRefreshMediaServer: () => ({ mutateAsync: mockRefreshServer, isPending: false }),
  useDisconnectMediaServer: () => ({ mutateAsync: mockDisconnectServer, isPending: false }),
}));
jest.mock('../hooks/useTuner', () => ({
  useTunerStatus: () => mockTunerStatus(),
  useTunerSettings: () => mockTunerSettings(),
  useUpdateTunerSettings: () => ({ mutateAsync: mockUpdateTunerSettings, isPending: false }),
}));
jest.mock('../hooks/useBaseUrls', () => ({ useBaseUrls: () => ({ data: [], isLoading: false }) }));
jest.mock('../hooks/useTVChannels', () => ({ useTVChannelPage: () => ({ data: { items: [], total: 0 }, isLoading: false }) }));
jest.mock('../hooks/useChannels', () => ({ useAcestreamChannels: () => ({ data: { items: [] }, isLoading: false }) }));
jest.mock('@tanstack/react-query', () => ({ ...jest.requireActual('@tanstack/react-query'), useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }) }));

const PLEX_STEPS = [
  'In Plex Web open Settings > Live TV & DVR and choose Set Up Plex Tuner (Plex Pass is required).',
  'Click "Don\'t see your HDHomeRun device? Enter its network address manually" and paste the tuner address.',
  'Pick any country, then choose "Have an XMLTV guide on your server?" and paste the guide URL.',
  'Review the channel mapping and finish. After channels change here, use Manage Channels > Rescan in Plex.',
];

const tunerStatus = (overrides: Record<string, unknown> = {}) => ({
  data: {
    channel_count: 12,
    renumbered: [],
    overflow: 0,
    device_id: 'ACE12345',
    urls: {
      tuner: 'http://192.168.1.10:8000/tuner',
      lineup: 'http://192.168.1.10:8000/tuner/lineup.json',
      guide: 'http://192.168.1.10:8000/tuner/guide.xml',
      playlist: 'http://192.168.1.10:8000/tuner/playlist.m3u',
      epg: 'http://192.168.1.10:8000/tuner/epg.xml',
      stream_template: 'http://192.168.1.10:8000/tuner/channel/{tv_channel_id}.ts',
    },
    ffmpeg_available: true,
    allowed_networks: ['192.168.0.0/16'],
    client_ip: '192.168.1.5',
    peer: '192.168.1.5',
    client_allowed: true,
    client_source: 'direct',
    warnings: [],
    recent_denials: [],
    ...overrides,
  },
});

const pages = { 'public-address': PublicAddress, 'web-player': WebPlayer, 'remote-players': RemotePlayers, 'media-servers': MediaServers, telegram: Telegram };
const renderPage = (page: keyof typeof pages = 'remote-players') => {
  const Page = pages[page];
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <TestMemoryRouter>
        <Page />
      </TestMemoryRouter>
    </ThemeProvider>
  );
};

describe('Integration pages', () => {
  it('offers Android pause and volume but no unsupported stop button', () => {
    mockPlayers.mockReturnValue({ data: [{ id: 5, name: 'Android TV', kind: 'vlc_android', host: '192.168.1.20', port: 8443, has_password: true }], isLoading: false });
    renderPage('remote-players');
    expect(screen.getByRole('button', { name: 'Pause Android TV' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stop Android TV' })).not.toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Volume Android TV' })).toHaveAttribute('aria-valuemax', '100');
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockUpdateTunerSettings.mockImplementation(async (data: unknown) => data);
    mockPublicUrl.mockReturnValue({ data: { url: 'http://localhost:8000', source: 'request', warnings: ['localhost', 'unset'] }, isLoading: false });
    mockCapabilities.mockReturnValue({ data: { ffmpeg_available: true, ffmpeg_path: '/opt/ffmpeg/bin/ffmpeg', max_sessions: 3, hls_dir: '/tmp/x' } });
    mockStreams.mockReturnValue({ data: { streams: [] } });
    mockPlayers.mockReturnValue({
      data: [{ id: 1, name: 'Living room', kind: 'vlc', host: '192.168.1.20', port: 8080, username: null, base_url_id: null, has_password: true, created_at: '', updated_at: '' }],
      isLoading: false,
    });
    mockStatus.mockReturnValue({ data: { state: 'playing', title: 'Arena TV', position_s: 61, length_s: null, volume_pct: 50, message: null }, error: null });
    mockServers.mockReturnValue({
      data: [
        {
          id: 1, kind: 'jellyfin', name: 'Jelly', base_url: 'http://192.168.1.12:8096', tuner_mode: 'hdhomerun', enabled: true,
          auto_refresh: true, has_api_key: true, connected: true, tuner_host_id: 'th-1', listing_provider_id: 'lp-1', dvr_key: null,
          last_sync_at: new Date(Date.now() - 12 * 60_000).toISOString(), last_sync_status: 'ok', last_error: null,
          server_version: '10.9.11', created_at: '', updated_at: '',
        },
        {
          id: 2, kind: 'plex', name: 'Plex', base_url: 'http://192.168.1.13:32400', tuner_mode: 'hdhomerun', enabled: true,
          auto_refresh: true, has_api_key: false, connected: true, tuner_host_id: null, listing_provider_id: null, dvr_key: 'dvr-9',
          last_sync_at: null, last_sync_status: 'manual', last_error: null, server_version: '1.40.0', created_at: '', updated_at: '',
        },
      ],
      isLoading: false,
    });
    mockServerStatus.mockImplementation((id: number) =>
      id === 1
        ? { data: { connected: true, channel_count: 42, refresh_state: 'Idle', last_result: 'Completed', steps: [], paste: {}, error: null } }
        : {
            data: {
              connected: true, channel_count: null, refresh_state: null, last_result: null, steps: PLEX_STEPS,
              paste: {
                tuner_address: '192.168.1.10:8000/tuner',
                guide_url: 'http://192.168.1.10:8000/tuner/guide.xml',
                device_id: 'ACE12345',
              },
              error: null,
            },
          }
    );
    mockTunerStatus.mockReturnValue(tunerStatus());
    mockTunerSettings.mockReturnValue({ data: { friendly_name: 'AceStream Tuner', tuner_count: 4, max_channels: 450, only_online: false }, isLoading: false });
  });

  it.each([
    ['public-address', 'Public address'], ['web-player', 'Web player'],
    ['remote-players', 'Remote players'], ['media-servers', 'Media servers'], ['telegram', 'Telegram'],
  ] as const)('renders only the %s setup and its queries', (page, title) => {
    renderPage(page);
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    for (const [name, hook] of [
      ['public-address', mockPublicUrl], ['web-player', mockStreams],
      ['remote-players', mockPlayers], ['media-servers', mockServers],
    ] as const) {
      if (name === page) expect(hook).toHaveBeenCalled();
      else expect(hook).not.toHaveBeenCalled();
    }
    expect(screen.queryByRole('heading', { level: 1, name: 'Integrations' })).not.toBeInTheDocument();
  });

  it('does not allow saving an unknown public address after a failed read', () => {
    mockPublicUrl.mockReturnValue({ data: undefined, error: new Error('Read failed'), refetch: jest.fn() });
    renderPage('public-address');
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the public address');
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('warns about a localhost public address and saves a new one', async () => {
    mockUpdatePublicBaseUrl.mockResolvedValue(undefined);
    renderPage('public-address');
    const section = screen.getByRole('region', { name: 'Public address' });
    const warnings = within(section).getAllByRole('alert');
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toHaveTextContent(/only works from this machine/);
    fireEvent.change(within(section).getByRole('textbox', { name: 'Public address' }), { target: { value: 'http://192.168.1.10:8000' } });
    fireEvent.click(within(section).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mockUpdatePublicBaseUrl).toHaveBeenCalledWith('http://192.168.1.10:8000'));
    // The Plex cards paste absolute URLs built from this address, so their
    // status queries have to be re-read too.
    await waitFor(() => expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ['media-servers'] }));
  });

  it.each([
    ['media-servers', 'Unable to load media servers', 'No media servers yet'],
    ['remote-players', 'Unable to load players', 'No players yet'],
    ['web-player', 'Unable to check the web player', 'ffmpeg ready'],
  ] as const)('reports a failed load on %s', (page, message, empty) => {
    const failed = { data: undefined, isLoading: false, isError: true, error: new Error('Request failed'), refetch: jest.fn() };
    mockServers.mockReturnValue(failed);
    mockPlayers.mockReturnValue(failed);
    mockCapabilities.mockReturnValue(failed);
    renderPage(page);
    expect(screen.getByText(message)).toBeVisible();
    expect(screen.queryByText(empty)).not.toBeInTheDocument();
  });

  it('does not claim ffmpeg is ready before the capabilities answer', () => {
    mockCapabilities.mockReturnValue({ data: undefined, isError: false, error: null });
    renderPage('web-player');
    const web = screen.getByRole('region', { name: 'Web player' });
    expect(within(web).getByText('Checking ffmpeg…')).toBeInTheDocument();
    expect(within(web).queryByText(/ffmpeg ready/)).not.toBeInTheDocument();
  });

  it('names what is streaming and shows relays next to browser sessions', () => {
    mockStreams.mockReturnValue({
      data: {
        streams: [
          {
            kind: 'browser',
            id: 'sess-1',
            content_id: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
            channel_name: 'Arena TV',
            state: 'ready',
            viewers: 2,
            peers: 7,
            client_label: null,
            started_at: null,
          },
          {
            kind: 'relay',
            id: 'relay-1',
            content_id: 'ffeeddccbbaa00998877665544332211aabbccdd',
            channel_name: null,
            state: 'streaming',
            viewers: 1,
            peers: null,
            client_label: 'tuner:192.168.1.5',
            started_at: new Date(Date.now() - 4 * 60_000).toISOString(),
          },
        ],
      },
    });
    renderPage('web-player');

    const web = screen.getByRole('region', { name: 'Web player' });
    const rows = within(web).getAllByRole('listitem');
    expect(rows).toHaveLength(2);

    // The name, not the 40-character id, is what the row is called; the id stays
    // on the row for anyone who needs it.
    expect(within(rows[0]).getByText('Arena TV')).toBeInTheDocument();
    expect(within(rows[0]).getByText('a1b2c3d4e5f60718293a4b5c6d7e8f9012345678')).toBeInTheDocument();
    expect(within(rows[0]).getByText(/In a browser · 2 viewers · 7 peers/)).toBeInTheDocument();
    expect(within(rows[0]).getByText('Playing')).toBeInTheDocument();

    // A relay is a stream too, and without a known channel the head of the id names it.
    expect(within(rows[1]).getByText('Unnamed stream ffeeddcc…')).toBeInTheDocument();
    expect(within(rows[1]).getByText(/Media server or player at 192\.168\.1\.5 · started 4 min ago/)).toBeInTheDocument();
    expect(within(rows[1]).getByText('Streaming')).toBeInTheDocument();

    expect(screen.getByRole('status', { name: 'Web player summary' })).toHaveTextContent('Sessions2');
  });

  it('shows player cards with live status, transport and a menu with confirm on delete', async () => {
    mockDelete.mockResolvedValue(undefined);
    renderPage('remote-players');
    const card = screen.getByRole('group', { name: 'Player Living room' });
    expect(within(card).getByText(/Playing.*Arena TV/)).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Pause Living room' }));
    await waitFor(() => expect(mockCommand).toHaveBeenCalledWith({ id: 1, command: 'pause' }));
    fireEvent.click(within(card).getByRole('button', { name: 'More actions for Living room' }));
    expect(screen.getByRole('menuitem', { name: 'Send channel…' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete Living room?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith(1));
  });

  it('keeps the volume where the user left it instead of snapping back to the last poll', async () => {
    mockCommand.mockResolvedValue(undefined);
    renderPage('remote-players');
    const card = screen.getByRole('group', { name: 'Player Living room' });
    const slider = within(card).getByRole('slider', { name: 'Volume Living room' }) as HTMLInputElement;
    expect(slider.value).toBe('50');

    fireEvent.change(slider, { target: { value: '75' } });
    await waitFor(() => expect(mockCommand).toHaveBeenCalledWith({ id: 1, command: 'volume', value: 75 }));
    // The 5 s poll still reports 50; the slider must not jump back under the user.
    expect(slider.value).toBe('75');
  });

  it('bounds the volume slider by what the player accepts', () => {
    // Kodi's API clamps at 100 %, so a 0-200 slider would do nothing above half.
    mockPlayers.mockReturnValue({
      data: [
        { id: 1, name: 'Living room', kind: 'vlc', host: '192.168.1.20', port: 8080, username: null, base_url_id: null, has_password: true, created_at: '', updated_at: '' },
        { id: 2, name: 'Bedroom', kind: 'kodi', host: '192.168.1.21', port: 8080, username: 'kodi', base_url_id: null, has_password: true, created_at: '', updated_at: '' },
      ],
      isLoading: false,
    });
    renderPage('remote-players');

    const vlc = within(screen.getByRole('group', { name: 'Player Living room' })).getByRole('slider', { name: 'Volume Living room' });
    const kodi = within(screen.getByRole('group', { name: 'Player Bedroom' })).getByRole('slider', { name: 'Volume Bedroom' });

    expect(vlc).toHaveAttribute('aria-valuemax', '200');
    expect(kodi).toHaveAttribute('aria-valuemax', '100');
  });

  it('opens the add dialog and runs Test connection with the guided VLC message', async () => {
    mockTest.mockResolvedValue({
      reachable: true,
      authenticated: false,
      version: null,
      message: 'no password',
      hint: "VLC's web interface has no password. In VLC: Tools > Preferences",
      tuner_access: { addresses: ['192.168.1.20'], allowed: true },
    });
    renderPage('remote-players');
    fireEvent.click(screen.getByRole('button', { name: 'Add player' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add player' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: 'Bedroom' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Host' }), { target: { value: '192.168.1.21' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Test connection' }));
    expect(await within(dialog).findByText(/Tools > Preferences/)).toBeInTheDocument();
    expect(mockTest).toHaveBeenCalledWith(expect.objectContaining({ kind: 'vlc', host: '192.168.1.21', port: 8080 }));
  });

  it('gives the same Test connection verdict from a player card as from the dialog', async () => {
    // Reachable and authenticated, but the player cannot fetch our stream link:
    // the card used to call that a plain success.
    mockTestSaved.mockResolvedValue({
      reachable: true,
      authenticated: true,
      version: '3.0.20',
      message: 'connected',
      hint: null,
      tuner_access: { addresses: ['192.168.1.20'], allowed: false },
    });
    renderPage('remote-players');

    const card = screen.getByRole('group', { name: 'Player Living room' });
    fireEvent.click(within(card).getByRole('button', { name: 'More actions for Living room' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Test connection' }));

    const alert = await screen.findByText(/Living room: Connected \(version 3\.0\.20\)\./);
    expect(alert).toHaveTextContent(/outside TUNER_ALLOWED_NETWORKS/);
  });

  it('gives the same Test connection verdict from a media server card as from the dialog', async () => {
    mockTestServer.mockResolvedValue({
      reachable: true,
      authenticated: true,
      credentials: 'ok',
      version: '10.9.11',
      message: 'Jellyfin is reachable',
      tuner_access: { addresses: ['192.168.1.12'], allowed: false },
    });
    renderPage('media-servers');

    const card = screen.getByRole('group', { name: 'Media server Jelly' });
    fireEvent.click(within(card).getByRole('button', { name: 'More actions for Jelly' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Test connection' }));

    expect(await screen.findByText(/Jelly: Jellyfin is reachable \(version 10\.9\.11\)\./)).toHaveTextContent(
      /is outside TUNER_ALLOWED_NETWORKS/
    );
  });

  it('adds Sportarr with an API key and a fixed M3U tuner', async () => {
    mockCreateServer.mockResolvedValue({});
    renderPage('media-servers');
    fireEvent.click(screen.getByRole('button', { name: 'Add media server' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Add media server' }));
    fireEvent.mouseDown(dialog.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'Sportarr' }));
    expect(dialog.getByText(/Trusted Stream Networks/)).toBeVisible();
    expect(dialog.queryByRole('radio')).toBeNull();
    fireEvent.change(dialog.getByRole('textbox', { name: 'Name' }), { target: { value: 'Sports' } });
    fireEvent.change(dialog.getByRole('textbox', { name: 'Address' }), { target: { value: 'http://sportarr:1867' } });
    const add = dialog.getByRole('button', { name: 'Add media server' });
    expect(add).toBeDisabled();
    fireEvent.change(dialog.getByLabelText(/^API key/), { target: { value: 'sample' } });
    fireEvent.click(add);
    await waitFor(() => expect(mockCreateServer).toHaveBeenCalledWith({
      name: 'Sports', kind: 'sportarr', api_key: 'sample', base_url: 'http://sportarr:1867', tuner_mode: 'm3u', auto_refresh: true,
    }));
  });

  it('shows the Sportarr provider count and reports a remote guide failure', async () => {
    mockServers.mockReturnValue({ data: [{ id: 3, kind: 'sportarr', name: 'Sports', connected: true,
      base_url: 'http://sportarr:1867', last_sync_status: 'ok', last_sync_at: null }] });
    mockServerStatus.mockReturnValue({ data: { connected: true, channel_count: 7, error: 'Guide failed' } });
    renderPage('media-servers');
    const card = within(screen.getByRole('group', { name: 'Media server Sports' }));
    expect(card.getByText(/7 channels in Sportarr/)).toBeVisible();
    expect(card.getByText('Refresh failed')).toBeVisible();
    expect(card.queryByText('Guide up to date')).toBeNull();
    fireEvent.click(card.getByRole('button', { name: 'Disconnect Sports' }));
    expect(await screen.findByText(/recording history/)).toBeVisible();
    expect(mockDisconnectServer).not.toHaveBeenCalled();
  });

  it('tells a Jellyfin without an API key where to make one instead of calling it rejected', async () => {
    mockTestServer.mockResolvedValue({
      reachable: true,
      authenticated: false,
      credentials: 'missing',
      version: '10.9.11',
      message: 'Jellyfin needs an administrator API key. In Jellyfin open Dashboard > API Keys, create one, and paste it here.',
      tuner_access: { addresses: ['192.168.1.12'], allowed: true },
    });
    renderPage('media-servers');

    fireEvent.click(screen.getByRole('button', { name: 'Add media server' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add media server' });
    expect(within(dialog).getByText(/Dashboard > API Keys and create one/)).toBeInTheDocument();

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Address' }), { target: { value: 'http://192.168.1.12:8096' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Test connection' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(/needs an administrator API key/);
    expect(alert).toHaveTextContent(/Dashboard > API Keys/);
    expect(alert.className).toMatch(/Warning/);
    expect(alert).not.toHaveTextContent(/reject/i);
  });

  it('calls a refused API key an error, not a missing one', async () => {
    mockTestServer.mockResolvedValue({
      reachable: true,
      authenticated: false,
      credentials: 'rejected',
      version: '10.9.11',
      message: 'Jellyfin rejected this API key. It must be an administrator API key from Dashboard > API Keys.',
      tuner_access: { addresses: ['192.168.1.12'], allowed: true },
    });
    renderPage('media-servers');

    fireEvent.click(screen.getByRole('button', { name: 'Add media server' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add media server' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Address' }), { target: { value: 'http://192.168.1.12:8096' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Test connection' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(/rejected this API key/);
    expect(alert.className).toMatch(/Error/);
  });

  it('shows a connected Jellyfin card with two visible actions and confirms Disconnect and Delete', async () => {
    mockDisconnectServer.mockResolvedValue(undefined);
    mockDeleteServer.mockResolvedValue(undefined);
    renderPage('media-servers');
    const card = screen.getByRole('group', { name: 'Media server Jelly' });
    expect(within(card).getByText('Connected')).toBeInTheDocument();
    expect(within(card).getByText('Guide up to date')).toBeInTheDocument();
    expect(within(card).getByText(/42 channels/)).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Refresh now Jelly' })).toBeEnabled();

    fireEvent.click(within(card).getByRole('button', { name: 'More actions for Jelly' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Edit', 'Test connection', 'Delete']);
    fireEvent.keyDown(menu, { key: 'Escape' });

    fireEvent.click(within(card).getByRole('button', { name: 'Disconnect Jelly' }));
    const disconnect = await screen.findByRole('dialog', { name: 'Disconnect Jelly?' });
    expect(disconnect).toHaveTextContent(/removes the AceStream tuner and its guide provider from Jellyfin/);
    fireEvent.click(within(disconnect).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(mockDisconnectServer).toHaveBeenCalledWith(1));

    fireEvent.click(within(card).getByRole('button', { name: 'More actions for Jelly' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(await screen.findByRole('dialog', { name: 'Delete Jelly?' })).toBeInTheDocument();
  });

  it('shows the Plex setup steps, copy buttons and a disabled refresh without a token', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    mockDisconnectServer.mockResolvedValue(undefined);
    renderPage('media-servers');
    const card = screen.getByRole('group', { name: 'Media server Plex' });
    expect(within(card).getByText('Rescan the guide in Plex')).toBeInTheDocument();
    expect(within(card).getByText(/Set Up Plex Tuner/)).toBeInTheDocument();
    expect(within(card).getAllByRole('listitem')).toHaveLength(PLEX_STEPS.length);
    expect(within(card).getByRole('button', { name: 'Refresh now Plex' })).toBeDisabled();

    fireEvent.click(within(card).getByRole('button', { name: 'Copy tuner address' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('192.168.1.10:8000/tuner'));
    fireEvent.click(within(card).getByRole('button', { name: 'Copy guide URL' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('http://192.168.1.10:8000/tuner/guide.xml'));

    // Plex disconnect only forgets the DVR key here, so it does not confirm.
    fireEvent.click(within(card).getByRole('button', { name: 'Disconnect Plex' }));
    await waitFor(() => expect(mockDisconnectServer).toHaveBeenCalledWith(2));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('offers the tuner mode radio only for Jellyfin and shows the probe message', async () => {
    mockTestServer.mockResolvedValue({
      reachable: true,
      authenticated: true,
      version: '10.9.11',
      message: 'Jellyfin is reachable',
      tuner_access: { addresses: ['192.168.1.12'], allowed: false },
    });
    renderPage('media-servers');
    fireEvent.click(screen.getByRole('button', { name: 'Add media server' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add media server' });
    expect(within(dialog).getByRole('radiogroup', { name: 'Channels reach Jellyfin as' })).toBeInTheDocument();

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Address' }), { target: { value: 'http://192.168.1.12:8096' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Test connection' }));
    expect(await within(dialog).findByText(/Jellyfin is reachable/)).toBeInTheDocument();
    expect(within(dialog).getByText(/is outside TUNER_ALLOWED_NETWORKS/)).toBeInTheDocument();

    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Media server' }));
    fireEvent.click(screen.getByRole('option', { name: 'Plex' }));
    expect(within(dialog).queryByRole('radiogroup')).not.toBeInTheDocument();
  });

  it('explains an ineffective allowlist and the requests it denied', () => {
    mockTunerStatus.mockReturnValue(
      tunerStatus({
        warnings: ['TUNER_ALLOWLIST_INEFFECTIVE'],
        recent_denials: [{ client_ip: '203.0.113.9', peer: '203.0.113.9', path: '/tuner/lineup.json', at: 1 }],
      })
    );
    renderPage('public-address');
    const section = screen.getByRole('region', { name: 'Public address' });
    const alerts = within(section).getAllByRole('alert');
    expect(alerts).toHaveLength(4);
    const text = alerts.map((alert) => alert.textContent).join(' | ');
    expect(text).toMatch(/hides real client addresses/);
    expect(text).toMatch(/Requests from 203\.0\.113\.9 were denied/);
    expect(text).toMatch(/\/tuner\/lineup\.json/);
  });

  it('warns instead of claiming success when connecting Plex leaves it without a DVR', async () => {
    const plex = {
      id: 2, kind: 'plex', name: 'Plex', base_url: 'http://192.168.1.13:32400', tuner_mode: 'hdhomerun', enabled: true,
      auto_refresh: true, has_api_key: false, connected: false, tuner_host_id: null, listing_provider_id: null, dvr_key: null,
      last_sync_at: null, last_sync_status: 'manual', last_error: null, server_version: '1.40.0', created_at: '', updated_at: '',
    };
    mockServers.mockReturnValue({ data: [plex], isLoading: false });
    mockConnectServer.mockResolvedValue(plex);
    renderPage('media-servers');
    const card = screen.getByRole('group', { name: 'Media server Plex' });
    fireEvent.click(within(card).getByRole('button', { name: 'Connect Plex' }));
    await waitFor(() => expect(mockConnectServer).toHaveBeenCalledWith(2));
    expect(await screen.findByText(/Plex has no DVR using this tuner yet/)).toBeInTheDocument();
    expect(screen.queryByText('Plex is connected.')).not.toBeInTheDocument();
  });

  it('says a connected server is connected', async () => {
    const jelly = {
      id: 1, kind: 'jellyfin', name: 'Jelly', base_url: 'http://192.168.1.12:8096', tuner_mode: 'hdhomerun', enabled: true,
      auto_refresh: true, has_api_key: true, connected: false, tuner_host_id: null, listing_provider_id: null, dvr_key: null,
      last_sync_at: null, last_sync_status: 'never', last_error: null, server_version: '10.9.11', created_at: '', updated_at: '',
    };
    mockServers.mockReturnValue({ data: [jelly], isLoading: false });
    mockConnectServer.mockResolvedValue({ ...jelly, connected: true, tuner_host_id: 'th-1', listing_provider_id: 'lp-1' });
    renderPage('media-servers');
    const card = screen.getByRole('group', { name: 'Media server Jelly' });
    fireEvent.click(within(card).getByRole('button', { name: 'Connect Jelly' }));
    expect(await screen.findByText('Jelly is connected.')).toBeInTheDocument();
  });

  it('retains a tuner draft through a server refresh, language change and failed save', async () => {
    renderPage('media-servers');
    fireEvent.click(screen.getByRole('button', { name: 'Tuner settings' }));
    const input = screen.getByRole('textbox', { name: 'Tuner name' });
    fireEvent.change(input, { target: { value: 'Unsaved tuner' } });
    mockTunerSettings.mockReturnValue({ data: { friendly_name: 'Changed elsewhere', tuner_count: 8, max_channels: 400, only_online: true } });
    mockUpdateTunerSettings.mockRejectedValue(new Error('network failed'));
    try {
      await act(async () => { await i18next.changeLanguage('es'); });
      expect(screen.getByDisplayValue('Unsaved tuner')).toBe(input);
      fireEvent.click(screen.getByRole('button', { name: 'Guardar ajustes del sintonizador' }));
      await waitFor(() => expect(mockUpdateTunerSettings).toHaveBeenCalledTimes(1));
      expect(screen.getByDisplayValue('Unsaved tuner')).toBeInTheDocument();
      expect(screen.getAllByRole('alert').some(alert => alert.textContent?.includes('network failed'))).toBe(false);
    } finally { await act(async () => { await i18next.changeLanguage('en'); }); }
  });

  it('keeps tuner numbers the API would reject out of the request', async () => {
    renderPage('media-servers');
    const section = screen.getByRole('region', { name: 'Media servers' });
    fireEvent.click(within(section).getByRole('button', { name: 'Tuner settings' }));
    const streams = within(section).getByRole('spinbutton', { name: 'Streams at once' });
    const save = within(section).getByRole('button', { name: 'Save tuner settings' });

    fireEvent.change(streams, { target: { value: '' } });
    expect(within(section).getByText('Enter a whole number between 1 and 16.')).toBeInTheDocument();
    expect(save).toBeDisabled();

    fireEvent.change(streams, { target: { value: '20' } });
    expect(save).toBeDisabled();

    fireEvent.change(within(section).getByRole('spinbutton', { name: 'Most channels to publish' }), { target: { value: '0' } });
    expect(within(section).getByText('Enter a whole number between 1 and 1000.')).toBeInTheDocument();

    fireEvent.change(streams, { target: { value: '2' } });
    fireEvent.change(within(section).getByRole('spinbutton', { name: 'Most channels to publish' }), { target: { value: '300' } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(mockUpdateTunerSettings).toHaveBeenCalledWith(expect.objectContaining({ tuner_count: 2, max_channels: 300 })));
  });

  it('lets a slow engine have more time to start a channel', async () => {
    // A cold P2P start can take longer than 15 s per source (#226).
    renderPage('media-servers');
    const section = screen.getByRole('region', { name: 'Media servers' });
    fireEvent.click(within(section).getByRole('button', { name: 'Tuner settings' }));
    const perSource = within(section).getByRole('spinbutton', { name: 'Seconds per source' });
    const total = within(section).getByRole('spinbutton', { name: 'Seconds to start a channel' });
    const save = within(section).getByRole('button', { name: 'Save tuner settings' });
    expect(perSource).toHaveValue(15);
    expect(total).toHaveValue(45);

    fireEvent.change(perSource, { target: { value: '200' } });
    expect(within(section).getByText('Enter a whole number between 5 and 180.')).toBeInTheDocument();
    expect(save).toBeDisabled();

    fireEvent.change(perSource, { target: { value: '40' } });
    fireEvent.change(total, { target: { value: '58' } });
    fireEvent.click(save);
    await waitFor(() => expect(mockUpdateTunerSettings).toHaveBeenCalledWith(
      expect.objectContaining({ source_start_seconds: 40, startup_budget_seconds: 58 })));
  });

  it('saves Plex Desktop audio compatibility independently of video recovery', async () => {
    renderPage('media-servers');
    const section = screen.getByRole('region', { name: 'Media servers' });
    fireEvent.click(within(section).getByRole('button', { name: 'Tuner settings' }));
    const toggle = within(section).getByRole('checkbox', { name: 'Plex Desktop compatible audio' });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    expect(within(section).getByText(/video passes through without encoding/)).toBeVisible();
    fireEvent.click(within(section).getByRole('button', { name: 'Save tuner settings' }));
    await waitFor(() => expect(mockUpdateTunerSettings).toHaveBeenCalledWith(expect.objectContaining({
      plex_compatible_audio: true, experimental_transcoding: false,
    })));
  });

  it('requires explicitly enabling experimental transcoding recovery', async () => {
    renderPage('media-servers');
    const section = screen.getByRole('region', { name: 'Media servers' });
    fireEvent.click(within(section).getByRole('button', { name: 'Tuner settings' }));
    const toggle = within(section).getByRole('checkbox', { name: 'Experimental transcoding recovery' });
    expect(toggle).not.toBeChecked();
    expect(within(section).getByText(/original streams pass through without encoding/)).toBeVisible();
    fireEvent.click(toggle);
    expect(within(section).getByText(/Use at your own risk/)).toBeVisible();
    fireEvent.click(within(section).getByRole('button', { name: 'Save tuner settings' }));
    await waitFor(() => expect(mockUpdateTunerSettings).toHaveBeenCalledWith(expect.objectContaining({ experimental_transcoding: true })));
  });

  it('saves the tuner settings from the collapsible block', async () => {
    mockUpdateTunerSettings.mockResolvedValue({ friendly_name: 'Living room tuner', tuner_count: 4, max_channels: 450, only_online: false });
    renderPage('media-servers');
    const section = screen.getByRole('region', { name: 'Media servers' });
    fireEvent.click(within(section).getByRole('button', { name: 'Tuner settings' }));
    fireEvent.change(within(section).getByRole('textbox', { name: 'Tuner name' }), { target: { value: 'Living room tuner' } });
    fireEvent.click(within(section).getByRole('button', { name: 'Save tuner settings' }));
    await waitFor(() =>
      expect(mockUpdateTunerSettings).toHaveBeenCalledWith(
        expect.objectContaining({ friendly_name: 'Living room tuner', tuner_count: 4, max_channels: 450, only_online: false })
      )
    );
  });
});
