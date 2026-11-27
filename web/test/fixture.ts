// Synthetic tracking data (generated here, no real footage): four players on a calibrated court.
// Each point follows a scripted scenario so tests know the ground truth.
import type { AnalysisInput, Identity, TrackIn, TrackRow } from '../src/shared/coach/types';

export type Scenario = 'staggered' | 'together' | 'static_back';
export const IDENTITY: Identity = { me: [1], partner: [2], opp1: [3], opp2: [4] };
export const POINT_LEN = 14;
export const GAP = 2;

const lerp = (a: number, b: number, k: number) => a + (b - a) * Math.max(0, Math.min(1, k));

/** Court y for the near pair (net at y=10; larger y = further back). */
function nearY(s: Scenario, role: 'me' | 'partner', u: number): number {
  if (s === 'static_back') return 17;
  if (s === 'together') return lerp(17, 11.5, (u - 2) / 5);
  return role === 'me' ? lerp(17, 11.5, (u - 2) / 5) : 16.8; // staggered: I advance, partner stays back
}

export function makeInput(scenarios: Scenario[], o: { calibrated?: boolean; dropPartner?: boolean; hz?: number } = {}): AnalysisInput {
  const hz = o.hz ?? 10;
  const duration = scenarios.length * (POINT_LEN + GAP);
  const rows: Record<number, TrackRow[]> = { 1: [], 2: [], 3: [], 4: [] };
  const calibrated = o.calibrated ?? true;
  for (let i = 0; i < Math.round(duration * hz); i++) {
    const t = i / hz;
    const p = Math.min(scenarios.length - 1, Math.floor(t / (POINT_LEN + GAP)));
    const u = t - p * (POINT_LEN + GAP);
    const pos: Record<number, [number, number]> = {
      1: [3, nearY(scenarios[p], 'me', u)],
      2: [7, nearY(scenarios[p], 'partner', u)],
      3: [3, 2],
      4: [7, 2.5],
    };
    for (const id of [1, 2, 3, 4]) {
      if (id === 2 && o.dropPartner && u > 1) continue;
      const [cx, cy] = pos[id];
      const px = 100 + cx * 70, py = 60 + cy * 22; // fake image position
      rows[id].push([t, px - 15, py - 60, px + 15, py, 0.9, calibrated ? cx : null, calibrated ? cy : null, calibrated ? 4 : 0]);
    }
  }
  const tracks: TrackIn[] = [1, 2, 3, 4].map((id) => ({
    id, start: rows[id][0][0], end: rows[id][rows[id].length - 1][0], n: rows[id].length,
    median_court: calibrated ? [id % 2 ? 3 : 7, id <= 2 ? 16 : 2] : null, on_court_frac: calibrated ? 1 : 0,
    side: calibrated ? (id <= 2 ? 'near' : 'far') : null, thumb: null, frames: rows[id],
  }));
  return {
    schema_version: 1,
    video: { duration, width: 910, height: 512, fps: 30 },
    sampling_hz: hz,
    camera_segments: [{ start: 0, end: duration, static: true }],
    calibrations: [{ start: 0, end: duration, calibration: calibrated ? { valid: true, visible_y_range: [0, 17.7], method: 'auto', line_support: 0.9, reproj_err_px: 3 } : null, error: calibrated ? null : 'no court lines found' }],
    tracks,
    audio: { has_audio: true, onsets: scenarios.flatMap((_, p) => [3, 5, 7, 9, 11].map((u) => ({ t: p * (POINT_LEN + GAP) + u, strength: 3 }))) },
    points: scenarios.map((_, p) => ({ start: p * (POINT_LEN + GAP) + 0.5, end: p * (POINT_LEN + GAP) + POINT_LEN, impacts: 5, confidence: 'medium', source: 'auto' })),
    quality: { static_camera_frac: 1 },
    keyframes: [{ t: 1, file: 'keyframes/kf_00000001.jpg' }],
  };
}

export const CHUNK_SECONDS = 60;
/** The artifacts the media service uploads, built from a synthetic input. */
export function makeArtifacts(input: AnalysisInput): Record<string, string> {
  const n = Math.max(1, Math.floor(input.video.duration / CHUNK_SECONDS) + 1);
  const chunks: Record<string, TrackRow[]>[] = Array.from({ length: n }, () => ({}));
  for (const tr of input.tracks) for (const r of tr.frames) (chunks[Math.min(n - 1, Math.floor(r[0] / CHUNK_SECONDS))][tr.id] ??= []).push(r);
  const files: Record<string, string> = {};
  chunks.forEach((c, i) => { files[`chunks/c${String(i).padStart(4, '0')}.json`] = JSON.stringify(c); });
  files['summary.json'] = JSON.stringify({
    video: input.video, keyframes: input.keyframes,
    tracks: input.tracks.map((t) => ({ id: t.id, start: t.start, end: t.end, n: t.n, side: t.side, on_court_frac: t.on_court_frac, thumb: null, path: t.frames.filter((_, i) => i % 10 === 0).map((r) => r.slice(0, 5)) })),
    court: [],
  });
  files['playback.mp4'] = 'not-a-real-video:' + 'x'.repeat(5000);
  files['input.json'] = JSON.stringify({ ...input, tracks: input.tracks.map(({ frames, ...m }) => m), chunk_seconds: CHUNK_SECONDS, chunks: n });
  return files;
}
