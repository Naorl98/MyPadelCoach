// Where the app talks to, decided once at start from the build's settings. Pure: tested in Node.

export type AppEnvironment = 'development' | 'preview' | 'production';

/**
 * Parts of the app that are switched off. Their code stays; every entry point checks its switch, and a link into
 * a switched-off part shows a "not available" screen.
 * - coach: video analysis ("המאמן שלי"). Off: the analyzer is not part of the product for now.
 * - reels: the highlight reel. Off until it is rebuilt without the laptop-hosted media service.
 */
export interface Features { coach: boolean; reels: boolean }

export interface AppConfig {
  /** Origin of the API, without a trailing slash. '' in the browser build: the API is reached on the page's own origin. */
  apiBaseUrl: string;
  /** Origin of the website the app links to (password reset, legal pages, account deletion). */
  websiteUrl: string;
  environment: AppEnvironment;
  /** Product name shown in the app. */
  brand: string;
  features: Features;
}

/** The beta server. Used when a build does not set EXPO_PUBLIC_API_URL. */
export const DEFAULT_SERVER = 'https://my-padel-coach.naorlad98.workers.dev';
export const BRAND = 'VolleyAlley';

export interface ConfigInput {
  apiUrl?: string;
  websiteUrl?: string;
  environment?: string;
  /** true in a development bundle (__DEV__) */
  dev: boolean;
  /** true in the browser build */
  web: boolean;
  /** 'on' switches the part on; anything else leaves it off */
  featureCoach?: string;
  featureReels?: string;
}

const ENVIRONMENTS: readonly AppEnvironment[] = ['development', 'preview', 'production'];
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|[\w-]+\.local)$/;

/** An origin such as https://api.example.com. Plain http is accepted only for addresses on the local network. */
export function normaliseOrigin(value: string | undefined, name: string): string | null {
  const v = value?.trim();
  if (!v) return null;
  const m = /^(https?):\/\/([^/?#:]+)(:\d+)?\/?$/i.exec(v);
  if (!m) throw new Error(`${name} must be an origin such as https://api.example.com, without a path: "${v}"`);
  const [, scheme, host, port = ''] = m;
  if (scheme.toLowerCase() === 'http' && !LOCAL_HOST.test(host)) throw new Error(`${name} must use https outside the local network: "${v}"`);
  return `${scheme.toLowerCase()}://${host.toLowerCase()}${port}`;
}

export function resolveConfig(i: ConfigInput): AppConfig {
  const api = normaliseOrigin(i.apiUrl, 'EXPO_PUBLIC_API_URL') ?? DEFAULT_SERVER;
  const site = normaliseOrigin(i.websiteUrl, 'EXPO_PUBLIC_WEBSITE_URL') ?? api;
  const requested = i.environment?.trim();
  if (requested && !ENVIRONMENTS.includes(requested as AppEnvironment)) {
    throw new Error(`EXPO_PUBLIC_APP_ENV must be one of ${ENVIRONMENTS.join(', ')}: "${requested}"`);
  }
  return {
    apiBaseUrl: i.web ? '' : api,
    websiteUrl: site,
    environment: (requested as AppEnvironment) || (i.dev ? 'development' : 'production'),
    brand: BRAND,
    features: { coach: isOn(i.featureCoach), reels: isOn(i.featureReels) },
  };
}

const isOn = (v: string | undefined) => v?.trim().toLowerCase() === 'on';
