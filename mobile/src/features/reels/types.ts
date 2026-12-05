// The highlight reel ("סרטון התדמית שלי").

export interface ProfileReel { videoUrl: string; posterUrl: string; duration: number | null; width: number | null; height: number | null; publishedAt: number | null }
/** One excerpt of a source video, in seconds of that source. `uncertain`: chosen from sound or movement only, nobody confirmed it is play. */
export interface ReelSeg { sourceId: string; start: number; end: number; uncertain?: boolean; why?: string }
export interface ReelCand { start: number; end: number; score: number; uncertain: boolean; why: string; visible?: number | null }
export interface ReelSource {
  id: string; kind: 'video' | 'upload'; videoId: string | null; title: string; status: 'uploading' | 'ready'; duration: number | null; hasAudio: boolean | null;
  /** an analysed video: whether the owner marked themselves in it (excerpts then prefer moments they are in view) */
  identified: boolean | null; candidates: ReelCand[];
}
export interface ReelLimits { before: number; after: number; minSeg: number; maxSeg: number; maxSegments: number; maxSeconds: number; target: [number, number]; maxSources: number }
export interface MyReel {
  status: 'empty' | 'queued' | 'rendering' | 'ready' | 'failed'; statusDetail: string | null; mute: boolean;
  /** the edit as saved: null until the first automatic creation finished */
  segments: ReelSeg[] | null; limits: ReelLimits; sources: ReelSource[];
  /** the last finished render. `stale`: older than the saved edit. `published`: this exact render is on the profile. */
  draft: { token: string; videoUrl: string; posterUrl: string; duration: number | null; width: number | null; height: number | null; segments: ReelSeg[]; stale: boolean; published: boolean } | null;
  published: { token: string; videoUrl: string; posterUrl: string; duration: number | null; publishedAt: number | null } | null;
}
export interface ReelVideo { id: string; title: string; duration: number | null; createdAt: number; identified: boolean; points: number }
