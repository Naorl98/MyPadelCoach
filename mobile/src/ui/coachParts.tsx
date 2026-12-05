// Small pieces shared by the My Coach screens: the one-word state of an analysis, pills, the clock, a progress bar.
import { View } from 'react-native';
import type { VideoListItem } from '../../../web/src/client/api';
import type { XStrings } from '../../../web/src/client/strings';
import { fill } from '../lib/app';
import { C, Txt } from './kit';

export const clock = (t: number) => { const s = Math.max(0, Math.floor(t)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
export const mb = (n: number) => (n / 1024 / 1024).toFixed(n > 1024 ** 3 ? 0 : 1);

export type CoachState = keyof XStrings['coach']['states'];
export type Group = 'active' | 'input' | 'done';

/** One understandable state per analysis, derived from the upload, the job and the current report (same rules as the website). */
export function videoState(v: VideoListItem, x: XStrings): { state: CoachState; group: Group; hint: string } {
  const h = x.coach.hints;
  if (v.status === 'uploading') return { state: 'uploading', group: 'input', hint: h.uploading };
  if (v.status === 'uploaded' || v.status === 'processing') return { state: 'processing', group: 'active', hint: h.processing };
  if (v.status === 'failed') {
    if (v.status_detail === 'cancelled') return { state: 'cancelled', group: 'done', hint: h.failedRetry };
    return { state: 'failed', group: 'done', hint: v.job_retryable === 0 ? h.failedFinal : h.failedRetry };
  }
  if (v.status === 'needs_identity') return { state: 'identity', group: 'input', hint: h.identity };
  if (v.status === 'analyzing' || v.findings_n === null) return { state: 'analyzing', group: 'active', hint: h.processing };
  if (v.needs_confirmation) return { state: 'confirm', group: 'input', hint: h.confirm };
  const n = v.findings_n ?? 0;
  const limited = v.court_status && v.court_status !== 'ok' ? h.partialCourt : v.points_limited > 0 ? h.partialPoints : null;
  if (n === 0) return { state: limited ? 'partial' : 'empty', group: 'done', hint: limited ?? v.headline ?? '' };
  const count = n === 1 ? h.finding1 : fill(h.findings, { n });
  if (limited) return { state: 'partial', group: 'done', hint: `${count}. ${limited}` };
  return { state: 'complete', group: 'done', hint: v.general ? `${count}. ${h.general}` : count };
}

export type PillTone = 'good' | 'warn' | 'bad' | 'busy' | 'quiet';
const TONES: Record<PillTone, { bg: string; fg: string }> = {
  good: { bg: C.accentSoft, fg: C.accent }, warn: { bg: C.warnSoft, fg: C.warn }, bad: { bg: C.dangerSoft, fg: C.danger },
  busy: { bg: C.sunken, fg: C.ink }, quiet: { bg: C.sunken, fg: C.muted },
};
export const stateTone = (s: CoachState): PillTone => (s === 'complete' ? 'good' : s === 'failed' ? 'bad' : s === 'processing' || s === 'analyzing' ? 'busy' : s === 'cancelled' || s === 'empty' ? 'quiet' : 'warn');

export function Pill({ label, tone = 'quiet' }: { label: string; tone?: PillTone }) {
  const c = TONES[tone];
  return <View style={{ backgroundColor: c.bg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'flex-start' }}><Txt size={12.5} weight="600" style={{ color: c.fg }}>{label}</Txt></View>;
}

/** A progress bar; `value` 0..1, or null while the amount is not known. Always drawn left to right, like the numbers beside it. */
export function Bar({ value }: { value: number | null }) {
  return (
    <View accessibilityRole="progressbar" accessibilityValue={value === null ? undefined : { min: 0, max: 100, now: Math.round(value * 100) }} style={{ height: 8, borderRadius: 4, backgroundColor: C.sunken, overflow: 'hidden', direction: 'ltr' }}>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: C.accent, width: value === null ? '30%' : `${Math.max(2, Math.min(100, value * 100))}%`, opacity: value === null ? 0.5 : 1 }} />
    </View>
  );
}
