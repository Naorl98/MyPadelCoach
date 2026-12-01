import { courtPolylines, imageToCourt, inSegment, ManualCalibration, modelFrom, projectRow } from '../shared/court';
import type { AnalysisInput, TrackRow } from '../shared/coach/types';

export function manualCalibrations(video: { calibration_json?: string | null }): ManualCalibration[] {
  try {
    const v = video.calibration_json ? JSON.parse(video.calibration_json) : [];
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

export const sameSpan = (a: { start: number; end: number }, b: { start: number; end: number }) => Math.abs(a.start - b.start) < 0.01 && Math.abs(a.end - b.end) < 0.01;

/** Camera segments and how each one is calibrated (a marking by the user wins over the automatic result). */
export function segmentStates(header: Pick<AnalysisInput, 'camera_segments' | 'calibrations'>, manual: ManualCalibration[]) {
  return header.camera_segments.map((s) => {
    const auto = header.calibrations.find((c) => sameSpan(c, s));
    const man = manual.find((m) => sameSpan(m, s));
    return { start: s.start, end: s.end, static: s.static, source: man ? 'manual' as const : auto?.calibration?.valid ? 'auto' as const : null };
  });
}

/** The calibration list the engine sees: a manual calibration replaces the entry of its camera segment. */
export function withManualHeader<T extends Pick<AnalysisInput, 'calibrations' | 'quality' | 'video'>>(header: T, manual: ManualCalibration[]): T {
  if (!manual.length) return header;
  const calibrations = header.calibrations.map((c) => ({ ...c }));
  for (const m of manual) {
    const entry = {
      start: m.start, end: m.end, error: null,
      calibration: { valid: true, visible_y_range: m.support, method: 'manual', line_support: 0, reproj_err_px: m.check.fitPx, check: { n: m.check.n, maxHoldOutM: m.check.maxHoldOutM } },
    };
    const i = calibrations.findIndex((c) => sameSpan(c, m));
    if (i >= 0) calibrations[i] = entry; else calibrations.push(entry);
  }
  const dur = header.video.duration;
  const cal = calibrations.filter((c) => c.calibration?.valid).reduce((s, c) => s + (c.end - c.start), 0);
  return { ...header, calibrations, quality: { ...header.quality, calibrated_frac: dur ? Math.round(Math.min(1, cal / dur) * 1000) / 1000 : 0 } };
}

/** Re-project stored track rows inside manually calibrated segments (the rows stored in R2 are not modified). */
export function projectRows(manual: ManualCalibration[], rows: TrackRow[]): TrackRow[] {
  if (!manual.length) return rows;
  const models = manual.map((m) => ({ m, model: modelFrom(m.w, m.h, m.k1, m.H) }));
  return rows.map((r) => {
    const hit = models.find((x) => x.model && inSegment(x.m, r[0]));
    if (!hit) return r;
    const out = [...r] as TrackRow;
    projectRow(hit.model!, hit.m.support, out);
    return out;
  });
}

interface SummaryTrack { side: 'near' | 'far' | null; on_court_frac: number; path: number[][] }
/** Player-selection summary with the manual calibration applied: court lines, and each track's side from its 1 Hz path. */
export function withManualSummary<S extends { tracks: SummaryTrack[]; court: { start: number; end: number; lines: number[][][] }[] }>(summary: S, manual: ManualCalibration[]): S {
  const models = manual.map((m) => ({ m, model: modelFrom(m.w, m.h, m.k1, m.H)! })).filter((x) => x.model);
  if (!models.length) return summary;
  const court = [...summary.court.filter((c) => !manual.some((m) => sameSpan(m, c))), ...models.map((x) => ({ start: x.m.start, end: x.m.end, lines: courtPolylines(x.model, 24) }))];
  const tracks = summary.tracks.map((tr) => {
    const pts = tr.path.filter((p) => models.some((x) => inSegment(x.m, p[0])));
    if (pts.length < 2) return tr; // not seen inside a marked segment: keep the stored values
    const ys: number[] = [];
    let inside = 0;
    for (const p of pts) {
      const x = models.find((q) => inSegment(q.m, p[0]))!;
      const c = imageToCourt(x.model, (p[1] + p[3]) / 2, p[4]);
      if (!c || c[1] < x.m.support[0] - 0.3 || c[1] > x.m.support[1] + 0.3) continue;
      ys.push(c[1]);
      if (c[0] >= -0.5 && c[0] <= 10.5 && c[1] >= -0.5 && c[1] <= 20.5) inside++;
    }
    ys.sort((a, b) => a - b);
    const med = ys.length ? ys[ys.length >> 1] : null;
    return { ...tr, side: med === null ? null : med < 10 ? 'far' as const : 'near' as const, on_court_frac: Math.round((inside / pts.length) * 1000) / 1000 };
  });
  return { ...summary, court, tracks };
}

/** Court-y of the bottom image edge (what the frame cuts off nearest the camera), or null. */
export function bottomEdgeY(w: number, h: number, k1: number, H: number[][]): number | null {
  const model = modelFrom(w, h, k1, H);
  if (!model) return null;
  const ys = [0.25, 0.5, 0.75].map((f) => imageToCourt(model, w * f, h - 1)?.[1]).filter((y): y is number => y !== undefined).sort((a, b) => a - b);
  return ys.length === 3 ? ys[1] : null;
}
