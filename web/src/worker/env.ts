export type JobMessage =
  | { type: 'ingest'; jobId: string; videoId: string }
  | { type: 'analyze'; videoId: string; rev: number; pointId: string }
  | { type: 'report'; videoId: string; rev: number }
  | { type: 'clip'; postId: string }
  | { type: 'reel'; reelId: string };

export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  JOBS: Queue<JobMessage>;
  ASSETS: Fetcher;
  ENVIRONMENT: 'local' | 'preview' | 'production';
  /** Base URL of the media-processing service (FFmpeg + CV). */
  MEDIA_SERVICE_URL: string;
  MEDIA_SERVICE_URL_OVERRIDE?: string;
  /** Public base URL of this Worker, used for service callbacks and signed media URLs. */
  PUBLIC_BASE_URL: string;
  /** Shared HMAC secret for Worker <-> media service requests and callbacks. */
  SERVICE_SECRET: string;
  /** Secret for scoped, expiring media URLs. */
  URL_SIGNING_SECRET: string;
  /** Optional: Gemini API key (Worker secret). Enables wording polish of validated findings; text only. */
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GEMINI_FALLBACK_MODEL?: string;
  /** Set to "off" to disable the Gemini polish step even when a key is configured. */
  LLM_POLISH?: string;
  /** "on": trust the media service's visual check to confirm points. Off by default: a person confirms. */
  AUTO_CONFIRM_POINTS?: string;
  /** Optional mail provider for e-mail verification and password recovery (Resend). Without both, recovery is unavailable. */
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  /** "on": members may delete their own account. Off in production until the deletion policy is approved. */
  ACCOUNT_DELETION?: string;
  /** Comma-separated usernames that may review venues and moderate communities (Worker secret or var). */
  ADMIN_USERNAMES?: string;
  /** Google Places API (New) key, server side only. Discovery through Google stays off without it and without VENUE_SYNC_GOOGLE = "on". */
  GOOGLE_PLACES_API_KEY?: string;
  VENUE_SYNC_GOOGLE?: string;
  /** "off" disables the scheduled OpenStreetMap discovery pass. */
  VENUE_SYNC_OSM?: string;
  /** Requests one discovery run may make (default 120). */
  VENUE_SYNC_REQUEST_CAP?: string;
  /** Max upload size in bytes (string var). */
  MAX_UPLOAD_BYTES?: string;
}
