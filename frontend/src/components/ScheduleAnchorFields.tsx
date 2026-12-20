import { useUnsavedChanges } from './UnsavedChanges';
import { useUiText } from '../i18n/useUiText';
import React, { useState } from 'react';
import { Alert, Button, LinearProgress, Stack, TextField, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getScheduleAnchors, saveScheduleAnchors, type ScheduleAnchors } from '../services/configService';
import { getErrorMessage } from '../utils/errorUtils';

const jobs = [
  ['url_scraping', 'Scrape sources start time'],
  ['epg_refresh', 'EPG refresh start time'],
  ['channel_status', 'Stream checks start time'],
  ['offline_stream_cleanup', 'Offline cleanup start time'],
] as const;

export default function ScheduleAnchorFields() {
  const tUi = useUiText();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['scheduleAnchors'], queryFn: getScheduleAnchors });
  const [draft, setDraft] = useState<ScheduleAnchors | null>(null);
  const save = useMutation({ mutationFn: saveScheduleAnchors, onSuccess: data => {
    client.setQueryData(['scheduleAnchors'], data);
    void client.invalidateQueries({ queryKey: ['dashboard-background-tasks'] });
    setDraft(null);
  } });
  useUnsavedChanges(Boolean(draft), save.isPending);
  const config = draft ?? query.data;
  if (query.isLoading) return <LinearProgress aria-label={tUi("Loading schedule start times")} />;
  if (query.isError || !config) return <Alert severity="error" action={<Button onClick={() => void query.refetch()}>{tUi("Retry")}</Button>}>{tUi("Unable to load schedule start times.")}</Alert>;
  const change = (value: Partial<ScheduleAnchors>) => { setDraft({ ...config, ...value }); save.reset(); };
  return <Stack component="form" aria-label={tUi("Schedule start times")} spacing={2} onSubmit={(event: React.FormEvent) => {
    event.preventDefault();
    save.mutate(config);
  }}>
    <Typography variant="subtitle2" component="h3">{tUi("Schedule start times")}</Typography>
    <Typography variant="body2" color="text.secondary">{tUi("Jobs repeat at the intervals above. Leave a start time blank to count from application startup. Due maintenance jobs wait their turn, so a long run can delay the next job.")}</Typography>
    <TextField label={tUi("Schedule timezone")} size="small" required value={config.timezone} onChange={event => change({ timezone: event.target.value })} disabled={save.isPending} helperText={tUi("For example: Europe/Madrid or UTC. Intervals that divide evenly into an hour or day keep local clock times. Other intervals use elapsed time and can shift with daylight saving.")} />
    <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
      {jobs.map(([key, label]) => <TextField key={key} label={tUi(label)} type="time" size="small" value={config[key] ?? ''} disabled={save.isPending} InputLabelProps={{ shrink: true }} onChange={event => change({ [key]: event.target.value || null })} sx={theme => ({ flex: 1, colorScheme: theme.palette.mode })} />)}
    </Stack>
    <Typography variant="subtitle2" component="h3">{tUi("Automatic restarts")}</Typography>
    <Typography variant="body2" color="text.secondary">{tUi("Bundled services only. Leave blank to disable. Enter 1–10080 minutes. Restarts skip active playback and recordings managed by this app. External players may disconnect.")}</Typography>
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
      {(['acestream_restart_minutes', 'acexy_restart_minutes'] as const).map(key => (
        <TextField key={key} fullWidth size="small" type="number" disabled={save.isPending}
          label={key === 'acestream_restart_minutes' ? tUi("AceStream engine (minutes)") : tUi("Acexy proxy (minutes)")}
          inputProps={{ min: 1, max: 10080, step: 1 }} value={config[key] ?? ''}
          onChange={event => change({ [key]: event.target.value ? Number(event.target.value) : null })} />
      ))}
    </Stack>
    {save.isError && <Alert severity="error">{getErrorMessage(save.error)}</Alert>}
    {save.isSuccess && <Alert severity="success">{tUi("Schedule saved.")}</Alert>}
    <Button type="submit" variant="outlined" disabled={!draft || save.isPending} sx={{ alignSelf: 'flex-start' }}>{save.isPending ? tUi("Saving…") : tUi("Save schedule")}</Button>
  </Stack>;
}
