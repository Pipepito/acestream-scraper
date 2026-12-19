import { useSettingDraft } from '../../hooks/useSettingDraft';
import { translateKnown } from '../../i18n/text';
import { uiText } from '../../i18n/text';
import { getLocale } from '../../i18n/locale';
import { useUiText } from '../../i18n/useUiText';
import React, { useRef, useState } from 'react';
import {
  Alert,
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Button,
  Chip,
  FormControlLabel,
  Grid,
  IconButton,
  List,
  ListItem,
  Paper,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
  useTheme,
} from '@mui/material';
import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import ContentSection from '../layout/ContentSection';
import RowActionsMenu from '../RowActionsMenu';
import { useConfirm } from '../ConfirmDialog';
import EmptyState from '../state/EmptyState';
import InlineStatusNotice from '../state/InlineStatusNotice';
import {
  useConnectMediaServer,
  useDeleteMediaServer,
  useDisconnectMediaServer,
  useMediaServerStatus,
  useMediaServers,
  useRefreshMediaServer,
  useTestMediaServer,
} from '../../hooks/useMediaServers';
import { useTunerSettings, useUpdateTunerSettings } from '../../hooks/useTuner';
import type { MediaServer } from '../../services/mediaServerService';
import type { TunerSettings } from '../../services/tunerService';
import { formatRelativeTime } from '../../utils/format';
import { describeMediaServerError, describeMediaServerProbe, KIND_LABEL, SYNC_META, SYNC_NEEDS_ATTENTION, type MediaServerNotify } from './mediaServerCopy';
import MediaServerDialog from './MediaServerDialog';

export interface MediaServersSectionProps {
  notify: MediaServerNotify;
}

/** Plex refreshes its own guide only when it has both a token and a known DVR. */
const canRefresh = (server: MediaServer): boolean => server.kind !== 'plex' || (server.has_api_key && Boolean(server.dvr_key));

interface PasteRowProps {
  label: string;
  value: string;
  copyLabel: string;
  onCopy: (label: string, value: string) => void;
}

const PasteRow: React.FC<PasteRowProps> = ({ label, value, copyLabel, onCopy }) => (
  <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
    <Typography variant="caption" color="text.secondary" sx={{ width: 108, flexShrink: 0 }}>
      {label}
    </Typography>
    <Typography variant="body2" sx={{ fontFamily: 'monospace', overflowWrap: 'anywhere', minWidth: 0, flex: 1 }}>
      {value}
    </Typography>
    <Tooltip title={copyLabel}>
      <IconButton size="small" aria-label={copyLabel} onClick={() => onCopy(label, value)}>
        <ContentCopyRoundedIcon fontSize="small" />
      </IconButton>
    </Tooltip>
  </Stack>
);

interface ServerCardProps {
  server: MediaServer;
  notify: MediaServerNotify;
  onEdit: () => void;
  onTest: () => void;
  onDelete: () => void;
  onDisconnect: () => void;
}

const ServerCard: React.FC<ServerCardProps> = ({ server, notify, onEdit, onTest, onDelete, onDisconnect }) => {
  const tUi = useUiText();
  const theme = useTheme();
  const { data: status } = useMediaServerStatus(server.id);
  const refresh = useRefreshMediaServer();
  const connect = useConnectMediaServer();
  const action = useRef(false);
  const sportarr = server.kind === 'sportarr';
  const connected = sportarr && status ? status.connected : server.connected;
  const syncStatus = sportarr && status?.error ? 'error'
    : sportarr && status?.refresh_state === 'pending' ? 'never' : server.last_sync_status;
  const attention = SYNC_NEEDS_ATTENTION.includes(syncStatus);
  const refreshable = sportarr ? server.connected : canRefresh(server);
  const channelCount = status?.channel_count ?? null;

  const copy = async (_label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      notify(() => (uiText('Copied to clipboard.')), 'success');
    } catch {
      notify(() => (uiText('Could not copy to the clipboard.')), 'error');
    }
  };

  const runRefresh = async () => {
    if (action.current) return;
    action.current = true;
    try {
      const result = await refresh.mutateAsync(server.id);
      notify(() => {
        if (result.status === 'manual') {
          return uiText('Set up the tuner in Plex and rescan the guide. Add an owner token for automatic refresh.');
        }
        if (result.status === 'error') {
          return uiText('The guide refresh failed. Test the connection and check Live TV setup in the media server.');
        }
        return sportarr
          ? uiText('Sportarr refreshed its channels and guide.')
          : uiText('{{name}} is refreshing its guide.', { name: server.name });
      }, result.status === 'ok' ? 'success' : 'warning');
    } catch (err) {
      notify(() => (describeMediaServerError(err)), 'error');
    } finally { action.current = false; }
  };

  const runConnect = async () => {
    if (action.current) return;
    action.current = true;
    try {
      // Plex answers happily without a token or before its DVR exists, and comes
      // back not connected — say so instead of claiming success the card denies.
      const saved = await connect.mutateAsync(server.id);
      if (saved.connected) {
        notify(() => (uiText('{{name}} is connected.', { name: server.name })), 'success');
        return;
      }
      notify(
        () => (saved.kind === 'plex'
          ? uiText('{{name}} answered, but Plex has no DVR using this tuner yet. Add it in Plex with the steps on this card, then connect again.', { name: server.name })
          : uiText('{{name}} answered, but it is not connected yet. Test the connection and try again.', { name: server.name })),
        'warning'
      );
    } catch (err) {
      notify(() => (describeMediaServerError(err)), 'error');
    } finally { action.current = false; }
  };

  return (
    <Paper
      variant="outlined"
      role="group"
      aria-label={tUi("Media server {{value0}}", { value0: server.name })}
      sx={{
        p: 2,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
        borderColor: theme.appTokens.surface.border,
        backgroundColor: theme.appTokens.surface.raised,
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
            {server.name}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
            {server.base_url}
          </Typography>
        </Box>
        <Chip size="small" label={KIND_LABEL[server.kind]} />
      </Stack>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <Chip
          size="small"
          variant="outlined"
          color={connected ? 'success' : 'default'}
          icon={connected ? <CheckCircleOutlineRoundedIcon /> : <ErrorOutlineRoundedIcon />}
          label={connected ? tUi("Connected") : tUi("Not connected")}
        />
        <Chip
          size="small"
          variant="outlined"
          color={attention ? 'warning' : 'default'}
          icon={attention ? <WarningAmberRoundedIcon /> : undefined}
          label={translateKnown(SYNC_META[syncStatus])}
        />
      </Stack>
      <Typography variant="body2" color="text.secondary">
        {tUi("Last guide refresh")}{' '}{formatRelativeTime(server.last_sync_at)}
        {channelCount === null ? '' : tUi(" · {{value0}} channels in {{value1}}", { value0: channelCount, value1: KIND_LABEL[server.kind] })}
      </Typography>
      {server.last_sync_status === 'error' && server.last_error ? (
        <Typography variant="body2" color="error.main">
          {getLocale() === 'en-US' ? server.last_error : tUi('The guide refresh failed. Test the connection and check Live TV setup in the media server.')}
        </Typography>
      ) : null}
      {status?.error ? (
        <Typography variant="body2" color="error.main">
          {getLocale() === 'en-US' ? status.error : tUi('Unable to read the media server status. Test its address and credentials.')}
        </Typography>
      ) : null}
      {server.kind === 'plex' ? (
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" color="text.secondary">
            {tUi("Live TV & DVR in Plex needs an active Plex Pass.")}</Typography>
          <List component="ol" dense sx={{ listStyleType: 'decimal', pl: 3, py: 0.5 }}>
            {(status?.steps ?? []).map((step) => (
              <ListItem key={step} sx={{ display: 'list-item', px: 0, py: 0.25 }} disableGutters>
                <Typography variant="body2">{translateKnown(step)}</Typography>
              </ListItem>
            ))}
          </List>
          <Stack spacing={0.5}>
            {status?.paste.tuner_address ? (
              <PasteRow label={tUi("Tuner address")} value={status.paste.tuner_address} copyLabel={tUi("Copy tuner address")} onCopy={(l, v) => void copy(l, v)} />
            ) : null}
            {status?.paste.guide_url ? (
              <PasteRow label={tUi("Guide URL")} value={status.paste.guide_url} copyLabel={tUi("Copy guide URL")} onCopy={(l, v) => void copy(l, v)} />
            ) : null}
          </Stack>
        </Box>
      ) : null}
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 'auto', pt: 1 }}>
        <Tooltip title={refreshable ? '' : sportarr ? tUi('Connect Sportarr first.') : tUi("Add a Plex token to refresh automatically")}>
          <span>
            <Button
              size="small"
              variant="outlined"
              aria-label={tUi("Refresh now {{value0}}", { value0: server.name })}
              disabled={!refreshable || refresh.isPending || connect.isPending}
              onClick={() => void runRefresh()}
            >
              {tUi("Refresh now")}</Button>
          </span>
        </Tooltip>
        {server.connected ? (
          <Button size="small" aria-label={tUi("Disconnect {{value0}}", { value0: server.name })} disabled={connect.isPending || refresh.isPending} onClick={onDisconnect}>
            {tUi("Disconnect")}</Button>
        ) : (
          <Button size="small" variant="contained" aria-label={tUi("Connect {{value0}}", { value0: server.name })} disabled={connect.isPending || refresh.isPending} onClick={() => void runConnect()}>
            {tUi("Connect")}</Button>
        )}
        <Box sx={{ ml: 'auto' }}>
          <RowActionsMenu
            label={tUi("More actions for {{value0}}", { value0: server.name })}
            actions={[
              { label: uiText("Edit"), onClick: onEdit },
              { label: uiText("Test connection"), onClick: onTest },
              { label: uiText("Delete"), danger: true, onClick: onDelete },
            ]}
          />
        </Box>
      </Stack>
    </Paper>
  );
};

interface NumberRange {
  min: number;
  max: number;
}

/** The ranges `TunerSettingsUpdate` accepts; anything else comes back as a bare 422. */
const TUNER_COUNT_RANGE: NumberRange = { min: 1, max: 16 };
const MAX_CHANNELS_RANGE: NumberRange = { min: 1, max: 1000 };
const START_SECONDS_RANGE: NumberRange = { min: 5, max: 180 };

/** The two numbers stay text while editing so a cleared field stays cleared instead of turning into 0. */
interface TunerFormState {
  friendly_name: string;
  tuner_count: string;
  max_channels: string;
  only_online: boolean;
  hide_unusable: boolean;
  plex_compatible_audio: boolean;
  experimental_transcoding: boolean;
  source_start_seconds: string;
  startup_budget_seconds: string;
}

const rangeError = (value: string, { min, max }: NumberRange): string | null => {
  const parsed = Number(value);
  const valid = value.trim() !== '' && Number.isInteger(parsed) && parsed >= min && parsed <= max;
  return valid ? null : uiText('Enter a whole number between {{min}} and {{max}}.', { min, max });
};

const toForm = (settings: TunerSettings): TunerFormState => ({
  friendly_name: settings.friendly_name,
  tuner_count: String(settings.tuner_count),
  max_channels: String(settings.max_channels),
  only_online: settings.only_online,
  hide_unusable: settings.hide_unusable ?? false,
  plex_compatible_audio: settings.plex_compatible_audio ?? false,
  experimental_transcoding: settings.experimental_transcoding ?? false,
  source_start_seconds: String(settings.source_start_seconds ?? 15),
  startup_budget_seconds: String(settings.startup_budget_seconds ?? 45),
});

/** Friendly name, stream cap and lineup size the tuner reports to Jellyfin and Plex. */
const TunerSettingsBlock: React.FC<{ notify: MediaServerNotify }> = ({ notify }) => {
  const tUi = useUiText();
  const { data } = useTunerSettings();
  const update = useUpdateTunerSettings();
  const draft = useSettingDraft(data ? JSON.stringify(toForm(data)) : undefined, '', update.isPending);
  const form: TunerFormState | null = draft.value ? JSON.parse(draft.value) as TunerFormState : null;
  const setForm = (change: (previous: TunerFormState | null) => TunerFormState | null) => {
    const next = change(form);
    if (next) draft.change(JSON.stringify(next));
  };
  const saving = useRef(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  const countError = form ? rangeError(form.tuner_count, TUNER_COUNT_RANGE) : null;
  const channelsError = form ? rangeError(form.max_channels, MAX_CHANNELS_RANGE) : null;
  const sourceStartError = form ? rangeError(form.source_start_seconds, START_SECONDS_RANGE) : null;
  const budgetError = form ? rangeError(form.startup_budget_seconds, START_SECONDS_RANGE) : null;
  const canSave = form !== null && countError === null && channelsError === null && sourceStartError === null && budgetError === null;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form || !canSave || saving.current) return;
    saving.current = true;
    setSaveError(null);
    try {
      const saved = await update.mutateAsync({
        friendly_name: form.friendly_name,
        tuner_count: Number(form.tuner_count),
        max_channels: Number(form.max_channels),
        only_online: form.only_online,
        hide_unusable: form.hide_unusable,
        plex_compatible_audio: form.plex_compatible_audio,
        experimental_transcoding: form.experimental_transcoding,
        source_start_seconds: Number(form.source_start_seconds),
        startup_budget_seconds: Number(form.startup_budget_seconds),
      });
      draft.saved(JSON.stringify(toForm(saved)));
      notify(() => (tUi("Tuner settings saved.")), 'success');
    } catch (err) {
      setSaveError(err);
      notify(() => (describeMediaServerError(err)), 'error');
    } finally { saving.current = false; }
  };

  return (
    <Accordion disableGutters elevation={0} square sx={{ mt: 2, bgcolor: 'transparent', '&::before': { display: 'none' } }}>
      <AccordionSummary expandIcon={<ExpandMoreRoundedIcon />} sx={{ px: 0 }}>
        <Typography component="h3" variant="subtitle2">
          {tUi("Tuner settings")}</Typography>
      </AccordionSummary>
      <AccordionDetails sx={{ px: 0 }}>
        <Stack component="form" spacing={2} onSubmit={(event: React.FormEvent) => void save(event)} aria-label={tUi("Tuner settings form")}>
          {saveError !== null && <Alert severity="error">{describeMediaServerError(saveError)}</Alert>}
          <Stack component="fieldset" disabled={update.isPending} spacing={2} sx={{ m: 0, p: 0, border: 0, minWidth: 0 }}>
          <TextField
            size="small"
            label={tUi("Tuner name")}
            value={form?.friendly_name ?? ''}
            onChange={(event) => setForm((prev) => (prev ? { ...prev, friendly_name: event.target.value } : prev))}
            inputProps={{ 'aria-label': uiText("Tuner name") }}
            helperText={tUi("The name Jellyfin and Plex show for this tuner.")}
            fullWidth
          />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              size="small"
              type="number"
              label={tUi("Streams at once")}
              value={form?.tuner_count ?? ''}
              onChange={(event) => setForm((prev) => (prev ? { ...prev, tuner_count: event.target.value } : prev))}
              inputProps={{ 'aria-label': uiText("Streams at once"), min: TUNER_COUNT_RANGE.min, max: TUNER_COUNT_RANGE.max, step: 1 }}
              error={countError !== null}
              helperText={countError ?? translateKnown("How many channels can play through the tuner at the same time.")}
              fullWidth
            />
            <TextField
              size="small"
              type="number"
              label={tUi("Most channels to publish")}
              value={form?.max_channels ?? ''}
              onChange={(event) => setForm((prev) => (prev ? { ...prev, max_channels: event.target.value } : prev))}
              inputProps={{ 'aria-label': uiText("Most channels to publish"), min: MAX_CHANNELS_RANGE.min, max: MAX_CHANNELS_RANGE.max, step: 1 }}
              error={channelsError !== null}
              helperText={channelsError ?? translateKnown("Plex stops saving channel maps at roughly 450-480 channels.")}
              fullWidth
            />
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              size="small"
              type="number"
              label={tUi("Seconds per source")}
              value={form?.source_start_seconds ?? ''}
              onChange={(event) => setForm((prev) => (prev ? { ...prev, source_start_seconds: event.target.value } : prev))}
              inputProps={{ 'aria-label': uiText("Seconds per source"), min: START_SECONDS_RANGE.min, max: START_SECONDS_RANGE.max, step: 1 }}
              error={sourceStartError !== null}
              helperText={sourceStartError ?? translateKnown("Time a source gets to start before the next one is tried. A cold engine can take 20 s.")}
              fullWidth
            />
            <TextField
              size="small"
              type="number"
              label={tUi("Seconds to start a channel")}
              value={form?.startup_budget_seconds ?? ''}
              onChange={(event) => setForm((prev) => (prev ? { ...prev, startup_budget_seconds: event.target.value } : prev))}
              inputProps={{ 'aria-label': uiText("Seconds to start a channel"), min: START_SECONDS_RANGE.min, max: START_SECONDS_RANGE.max, step: 1 }}
              error={budgetError !== null}
              helperText={budgetError ?? translateKnown("Total for all its sources. Keep it under the player timeout: Kodi gives up after about 30 s.")}
              fullWidth
            />
          </Stack>
          <FormControlLabel
            control={
              <Switch
                checked={form?.only_online ?? false}
                onChange={(event) => setForm((prev) => (prev ? { ...prev, only_online: event.target.checked } : prev))}
              />
            }
            label={tUi("Publish only channels that are online")}
          />
          <FormControlLabel
            control={<Switch checked={form?.hide_unusable ?? false} disabled={!form || update.isPending}
              onChange={(event) => setForm(prev => prev ? { ...prev, hide_unusable: event.target.checked } : prev)} />}
            label={tUi("Hide stale or repeatedly failing sources")}
          />
          <Typography variant="body2" color="text.secondary">{tUi("Leaves sources that failed five checks in a row and have not worked for a week, or with repeated playback failures, out of tuner lineups and playlists. Nothing is deleted; a source returns as soon as it works.")}</Typography>
          <FormControlLabel
            control={<Switch checked={form?.plex_compatible_audio ?? false} disabled={!form || update.isPending}
              onChange={(event) => setForm(prev => prev ? { ...prev, plex_compatible_audio: event.target.checked } : prev)} />}
            label={tUi("Plex Desktop compatible audio")}
          />
          <Typography variant="body2" color="text.secondary">
            {tUi("Converts audio tracks to stereo AAC/LATM for Plex Desktop. Keeps the original video quality unless experimental recovery is enabled. Uses server CPU and requires FFmpeg. Applies to new TV channel connections.")}</Typography>
          <FormControlLabel
            control={<Switch checked={form?.experimental_transcoding ?? false} disabled={!form || update.isPending}
              onChange={(event) => setForm(prev => prev ? { ...prev, experimental_transcoding: event.target.checked } : prev)} />}
            label={tUi("Experimental transcoding recovery")}
          />
          <Alert severity={form?.experimental_transcoding ? 'warning' : 'info'}>
            {form?.experimental_transcoding
              ? tUi("Use at your own risk. Each viewer uses CPU-intensive video and audio encoding. This can overload the server, increase bandwidth and reduce quality. Recovery without reconnecting is experimental and may not work in every player. Requires FFmpeg. Applies to new TV relay connections.")
              : form?.plex_compatible_audio
                ? tUi("Audio compatibility is enabled; video passes through without encoding. If a source fails, reconnect to the same TV channel URL.")
                : tUi("Default: original streams pass through without encoding. If a source fails, your player must reconnect to the same TV channel URL; the relay then prefers another working source. Enable automatic reconnection in your player.")}
          </Alert>
          <Box>
            <Button type="submit" variant="contained" size="small" aria-label={tUi("Save tuner settings")} disabled={!canSave || update.isPending}>
              {tUi("Save")}</Button>
          </Box>
        </Stack>
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
};

/** Saved media servers, what they know about our tuner, and the tuner's own settings. */
const MediaServersSection: React.FC<MediaServersSectionProps> = ({ notify }) => {
  const tUi = useUiText();
  const { data: servers = [], isLoading, isError, error, refetch } = useMediaServers();
  const remove = useDeleteMediaServer();
  const disconnect = useDisconnectMediaServer();
  const test = useTestMediaServer();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [editing, setEditing] = useState<MediaServer | null>(null);
  const [adding, setAdding] = useState(false);

  const handleDelete = async (server: MediaServer) => {
    const ok = await confirm(() => ({
      title: uiText("Delete {{name}}?", { name: server.name }),
      body:
        server.kind === 'sportarr' && server.tuner_host_id
          ? uiText("This also removes the IPTV provider and linked guide from Sportarr. You may lose channel mappings and recording history.")
          : server.kind === 'jellyfin' && server.connected
          ? uiText("The server is removed from this list. This also removes the tuner and guide provider from Jellyfin.")
          : uiText("The server is removed from this list."),
      confirmLabel: uiText("Delete"),
      danger: true,
    }));
    if (!ok) return;
    try {
      await remove.mutateAsync(server.id);
      notify(() => (uiText('Deleted {{name}}.', { name: server.name })), 'success');
    } catch (err) {
      notify(() => (describeMediaServerError(err)), 'error');
    }
  };

  const handleDisconnect = async (server: MediaServer) => {
    if (server.kind === 'jellyfin' || server.kind === 'sportarr') {
      const ok = await confirm(() => ({
        title: uiText("Disconnect {{name}}?", { name: server.name }),
        body: server.kind === 'sportarr'
          ? uiText("This also removes the IPTV provider and linked guide from Sportarr. You may lose channel mappings and recording history.")
          : uiText("This removes the AceStream tuner and its guide provider from Jellyfin. Jellyfin will re-run Refresh Guide and drop those channels."),
        confirmLabel: uiText("Disconnect"),
        danger: true,
      }));
      if (!ok) return;
    }
    try {
      await disconnect.mutateAsync(server.id);
      notify(() => (uiText('Disconnected {{name}}.', { name: server.name })), 'success');
    } catch (err) {
      notify(() => (describeMediaServerError(err)), 'error');
    }
  };

  const handleTest = async (server: MediaServer) => {
    try {
      // Same verdict the dialog's "Test connection" gives: one probe, one answer.
      const probe = await test.mutateAsync({ kind: server.kind, base_url: server.base_url, id: server.id });
      const verdict = describeMediaServerProbe(probe, server.kind);
      notify(() => (`${server.name}: ${describeMediaServerProbe(probe, server.kind).text}`), verdict.severity);
    } catch (err) {
      notify(() => (describeMediaServerError(err)), 'error');
    }
  };

  return (
    <ContentSection
      title={tUi("Media servers")}
      description={tUi("Share channels and guide data with Jellyfin, Plex or Sportarr.")}
      actions={
        <Button variant="contained" size="small" onClick={() => setAdding(true)}>
          {tUi("Add media server")}</Button>
      }
    >
      {isError ? (
        <InlineStatusNotice
          severity="error"
          title={tUi("Unable to load media servers")}
          description={describeMediaServerError(error)}
          action={
            <Button variant="outlined" size="small" onClick={() => void refetch()}>
              {tUi("Try again")}</Button>
          }
        />
      ) : isLoading ? (
        <Typography variant="body2">{tUi("Loading media servers…")}</Typography>
      ) : servers.length === 0 ? (
        <EmptyState title={tUi("No media servers yet")} description={tUi("Add a media server, then connect it to publish your channels.")} />
      ) : (
        <Grid container spacing={2}>
          {servers.map((server) => (
            <Grid item xs={12} md={6} key={server.id}>
              <ServerCard
                server={server}
                notify={notify}
                onEdit={() => setEditing(server)}
                onTest={() => void handleTest(server)}
                onDelete={() => void handleDelete(server)}
                onDisconnect={() => void handleDisconnect(server)}
              />
            </Grid>
          ))}
        </Grid>
      )}
      <TunerSettingsBlock notify={notify} />
      <MediaServerDialog
        open={adding || editing !== null}
        server={editing}
        onClose={() => {
          setAdding(false);
          setEditing(null);
        }}
        notify={notify}
      />
      {confirmDialog}
    </ContentSection>
  );
};

export default MediaServersSection;
