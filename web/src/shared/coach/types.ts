// Shared types for the coaching engine. Layers:
//   1. Observation  — what the video shows (measured from tracks / calibration / audio)
//   2. Finding      — an interpretation linked to observations, with an alternative explanation
//   3. Recommendation — one concrete action + a drill
// Times are seconds on the normalized playback timeline.

export type Role = 'me' | 'partner' | 'opp1' | 'opp2';
export type Mode = 'good' | 'bad' | 'open' | 'points' | 'match';
export type Level = 'beginner' | 'advanced';
export type Focus = 'positioning' | 'recovery' | 'footwork' | 'coordination';
export type Locale = 'he' | 'en';

/** One sampled detection: [t, x1, y1, x2, y2, conf, courtX|null, courtY|null, flags] (flags: 1 feet cut, 2 frame edge, 4 court valid) */
export type TrackRow = [number, number, number, number, number, number, number | null, number | null, number];

export interface TrackIn {
  id: number;
  start: number;
  end: number;
  n: number;
  median_court: [number, number] | null;
  on_court_frac: number;
  side: 'near' | 'far' | null;
  /** Is this a player of the filmed court? false: another court, a passer-by. null: could not be decided. Absent on old inputs. */
  member?: boolean | null;
  thumb?: { file: string; t: number; box: number[] } | null;
  frames: TrackRow[];
}

export interface AnalysisInput {
  schema_version: number;
  video: { duration: number; width: number; height: number; fps: number };
  sampling_hz: number;
  camera_segments: { start: number; end: number; static: boolean; stabilized?: boolean }[];
  calibrations: { start: number; end: number; calibration: { valid: boolean; visible_y_range: [number, number]; method: string; line_support: number; reproj_err_px: number; check?: { n: number; maxHoldOutM: number | null } | null } | null; error: string | null }[];
  tracks: TrackIn[];
  audio: { has_audio: boolean; onsets: { t: number; strength: number }[] };
  points: { start: number; end: number; impacts: number; confidence: string; source: string }[];
  quality: Record<string, unknown>;
  keyframes?: { t: number; file: string }[];
  /** Schema 2: the whole clip as states. Exchanges are also in `points`. */
  timeline?: TimelineSpan[];
  /** Schema 2: the people of the filmed court, each owning the track fragments that are them (at most two per side). */
  players?: PlayerSlot[];
  picker_t?: number | null;
}

export type TimelineState = 'play' | 'uncertain' | 'pause' | 'preparation' | 'ball_collection';
export interface TimelineSpan { start: number; end: number; state: TimelineState; inferred?: boolean }
export interface PlayerSlot { slot: string; side: 'near' | 'far'; tracks: number[]; seconds: number }

/** Which tracks belong to which person. A person can own several tracks (fragmentation, side changes). */
export interface Identity {
  me: number[];
  partner: number[];
  opp1: number[];
  opp2: number[];
}

/** What the media service could tell about whether a candidate interval is play. Evidence, not proof. */
export interface PlayEvidence {
  /** v2 (exchange detector): 'supported' | 'uncertain'. v1 (movement check): 'corroborated' | 'unverified'. */
  status: 'corroborated' | 'unverified' | 'supported' | 'uncertain';
  reason: string | null;
  impacts: number;
  both_sides: number;
  v?: number;
  strong?: number;
  presence?: number;
  /** The exchange touches the start or end of the file and may be cut off. */
  partial?: 'start' | 'end' | 'both' | null;
  /** What established it: hits that were heard, or (a file without sound) the ball-following window turning around. */
  basis?: 'sound' | 'window';
  turns?: number;
}

export interface PointSpec {
  id: string;
  idx: number;
  start: number;
  end: number;
  /**
   * True only when active play in [start, end] is established: a person confirmed or set the boundaries,
   * or (operator opt-in) the visual check corroborated the audio proposal. Tactical findings are issued
   * for confirmed points only — an audio-proposed interval can be a pause between points.
   */
  confirmed: boolean;
  /**
   * Confirmed by the automatic evidence alone, not by a person. Only the finding categories that were checked
   * against real footage are issued for such a point (AUTO_VALIDATED in engine.ts).
   */
  auto?: boolean;
  play?: PlayEvidence | null;
}

export interface AnalysisOptions {
  mode: Mode;
  level: Level;
  focus: Focus[];
  locale: Locale;
}

export type ObservationType =
  | 'depth_gap'        // partners separated front/back
  | 'advance'          // a player moved toward the net
  | 'retreat'          // a player moved away from the net
  | 'sync_advance'     // partners advanced together
  | 'net_pair'         // both partners in the net zone
  | 'same_half'        // both partners on one half; other half open
  | 'opponents_deep'   // both opponents back
  | 'mid_court'        // one player standing between the net position and the back, needs nobody else
  | 'visibility_gap';  // subject not measurable

export interface Observation {
  id: string;
  type: ObservationType;
  start: number;
  end: number;
  roles: Role[];
  /** Measured values only; units in the key name (m, s). */
  values: Record<string, number | string | boolean>;
  source: 'court_tracks' | 'image_tracks' | 'audio';
}

export type FindingKind = 'positive' | 'adjustment' | 'context';
export type Confidence = 'high' | 'medium' | 'low';

export interface EvidenceMoment {
  phase: 'before' | 'during' | 'after';
  t: number;
  text: string;
  observationId?: string;
}

export interface Finding {
  id: string;
  videoId: string;
  pointId: string | null;
  type: string; // finding template key, e.g. 'staggered_advance'
  kind: FindingKind;
  roles: Role[];
  start: number;
  end: number;
  evidence: { start: number; end: number }; // playable interval
  moments: EvidenceMoment[];
  title: string;
  interpretation: string;
  alternative: string | null;
  action: string;
  drill: string | null;
  confidence: Confidence;
  missingEvidence: string[];
  observationIds: string[];
  focus: Focus[];
  score: number; // ranking score (higher = more relevant)
  /** General report only: which pair the observation is about (no player was selected). */
  team?: 'near' | 'far';
}

export interface PointAnalysis {
  pointId: string;
  start: number;
  end: number;
  status: 'analyzed' | 'partial' | 'skipped' | 'unconfirmed';
  statusReason: string | null;
  coverage: { me: number; partner: number; pair: number }; // fraction of samples with court positions
  observations: Observation[];
  findings: Finding[];
  side: 'near' | 'far' | null;
  /**
   * Unconfirmed intervals only: how many findings this interval would yield IF a person confirmed it as play.
   * The findings themselves are never stored or shown; the count decides whether asking for confirmation is worth it.
   */
  potential?: number;
}

/** One part of the analysis, with what was measured and what is missing. Shown beside the findings. */
export interface ReportSection {
  key: 'court' | 'players' | 'play' | 'ball';
  status: 'ok' | 'partial' | 'missing';
  title: string;
  lines: string[];
}

export interface Pattern {
  type: string;
  kind: FindingKind;
  title: string;
  occurrences: number;
  eligible: number; // denominator: points where this pattern could be measured
  examples: { pointId: string; start: number; end: number }[];
  contrast: { pointId: string; start: number; end: number; note: string } | null;
}

export interface Priority {
  rank: number;
  type: string;
  title: string;
  why: string;
  action: string;
  drill: string;
  examples: { pointId: string; start: number; end: number }[];
}

export interface Report {
  videoId: string;
  rev: number;
  mode: Mode;
  level: Level;
  locale: Locale;
  generatedAt: number;
  headline: string;
  summary: string[];
  findings: Finding[]; // the selected findings to display, ranked
  points: { pointId: string; idx: number; start: number; end: number; status: string; statusReason: string | null; findingCount: number; confirmed: boolean; auto?: boolean; partial?: 'start' | 'end' | 'both' | null }[];
  /** The exchange to open first: the last one established as play. Absent on reports built before it existed. */
  featured?: { pointId: string; idx: number; start: number; end: number; reason: 'last_supported' | 'later_uncertain' | 'cut_off'; partial: 'start' | 'end' | 'both' | null; note: string } | null;
  /** The whole clip in order: play, uncertain, pause, preparation, ball collection. */
  timeline?: TimelineSpan[];
  /** Some intervals are only candidates: the user must confirm when play happened before they are analysed. */
  needsConfirmation: boolean;
  /** True when no player was selected: observations are about the two pairs, without personal advice. */
  general?: boolean;
  sections?: ReportSection[];
  patterns: Pattern[];
  priorities: Priority[];
  strengths: Pattern[];
  coverage: { totalSeconds: number; analyzedSeconds: number; partialSeconds: number; skippedSeconds: number; points: { analyzed: number; partial: number; skipped: number; failed: number; unconfirmed: number } };
  limitations: string[];
  engine: { version: string; llm: boolean };
}
