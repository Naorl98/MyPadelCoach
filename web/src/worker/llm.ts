// Optional wording polish with Gemini. Hybrid pipeline: computer vision produces structured findings,
// the deterministic engine writes safe text, and the LLM may only rephrase that text.
//
// Privacy: only finding text (title / interpretation / action) is sent. No video, frames, audio,
// identifiers or user data. If the call fails or the output fails validation, the deterministic
// text is kept, so reports never depend on the provider.
import type { Finding, Report } from '../shared/coach/types';
import { logSafe } from './lib';

export interface LlmEnv {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  /** Tried once when the primary model answers 429/503 (overloaded). Set to "none" to disable. */
  GEMINI_FALLBACK_MODEL?: string;
  LLM_POLISH?: string;
}

const DEFAULT_MODEL = 'gemini-3.8-flash';
const DEFAULT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const FIELDS = ['title', 'interpretation', 'action'] as const;
type Polished = { id: string; title: string; interpretation: string; action: string };

export function llmEnabled(env: LlmEnv): boolean {
  return !!env.GEMINI_API_KEY && env.LLM_POLISH !== 'off';
}

const numbers = (s: string) => s.match(/\d+(?:[.:]\d+)?/g) ?? [];
const has = (text: string, word: string) => text.toLowerCase().includes(word);
/** Subjects the rewording must not introduce: other sports, shots, ball facts, outcomes, praise beyond the text. */
const GUARDED = [
  'פיקלבול', 'טניס', 'סקווש', 'בדמינטון', 'pickleball', 'tennis', 'squash', 'badminton',
  'סמאש', 'ויבורה', 'בנדחה', 'וולי', 'לוב', 'סרב', 'הגשה', 'צ׳יקיטה', 'smash', 'vibora', 'víbora', 'bandeja', 'volley', 'lob', 'serve', 'chiquita',
  'ספין', 'סלייס', 'טופספין', 'spin', 'slice', 'topspin', 'כדור', 'ball',
  'ווינר', 'ניצח', 'הפסד', 'זכית', 'נקודת מפתח', 'winner', 'won ', 'lost ', 'unforced', 'error',
  'אלופ', 'מושלם', 'מדהים', 'נשק', 'champion', 'perfect', 'amazing', 'weapon',
  'מטר', ' m ', 'ס"מ', 'אחוז', 'percent',
];


/** Reject rewrites that add or drop numbers, change length wildly, or are empty. */
export function validatePolish(original: Finding, p: Polished): string | null {
  for (const f of FIELDS) {
    const a = original[f], b = p[f];
    if (typeof b !== 'string' || !b.trim()) return `${f}: empty`;
    if (b.length > a.length * 1.6 + 40 || b.length < a.length * 0.4) return `${f}: length out of bounds`;
    const na = [...numbers(a)].sort().join(','), nb = [...numbers(b)].sort().join(',');
    if (na !== nb) return `${f}: numbers changed`;
    // a rewrite may change the phrasing, never the subject: a sport, a shot, an outcome or a named technique
    // that the measured text did not mention is an invented fact
    const added = GUARDED.find((w) => has(b, w) && !has(a, w));
    if (added) return `${f}: added "${added}"`;
    if (b.includes('!') && !a.includes('!')) return `${f}: added emphasis`;
  }
  return null;
}

export function buildPrompt(findings: Finding[], locale: string, level: string): string {
  const lang = locale === 'he' ? 'Hebrew' : 'English';
  const items = findings.map((f) => ({ id: f.id, title: f.title, interpretation: f.interpretation, action: f.action }));
  return [
    `You edit padel coaching feedback written in ${lang} for a ${level} player.`,
    'Rewrite each item so it reads naturally, like a calm coach talking to the player. Keep it concise and plain: no exclamation marks, no praise or drama that the original does not contain.',
    'The sport is padel. Do not name any other sport, shot, technique or result that the original does not name.',
    'Hard rules: keep the exact meaning; keep every number exactly as written; do not add facts, shots, ball positions,',
    'outcomes, counts, percentages or measurements; do not remove hedges such as "may" or "cannot be confirmed";',
    `write in ${lang}; return the same ids.`,
    'Return JSON only: an array of objects with keys id, title, interpretation, action.',
    '',
    JSON.stringify(items),
  ].join('\n');
}

export async function polishReport(env: LlmEnv, report: Report, fetchImpl: typeof fetch = fetch): Promise<Report> {
  if (!llmEnabled(env) || !report.findings.length) return report;
  const primary = env.GEMINI_MODEL || DEFAULT_MODEL;
  const fallback = env.GEMINI_FALLBACK_MODEL === 'none' ? null : env.GEMINI_FALLBACK_MODEL || DEFAULT_FALLBACK_MODEL;
  const models = fallback && fallback !== primary ? [primary, fallback] : [primary];
  const body = JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: buildPrompt(report.findings, report.locale, report.level) }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0 },
  });
  try {
    let res: Response | null = null;
    let model = primary;
    for (model of models) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12_000);
      try {
        res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST', signal: ctrl.signal, body,
          headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY! },
        });
      } catch (e) {
        logSafe('llm.error', { model, error: e instanceof Error ? e.name : 'unknown' });
        res = null;
        continue; // timeout / network: try the fallback model once
      } finally {
        clearTimeout(timer);
      }
      if (res.ok) break;
      logSafe('llm.http_error', { model, status: res.status });
      if (res.status !== 429 && res.status !== 503) return report; // bad key / bad request: another model will not help
    }
    if (!res || !res.ok) return report;
    const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    const parsed = JSON.parse(text) as Polished[];
    if (!Array.isArray(parsed)) return report;
    const byId = new Map(parsed.map((p) => [p.id, p]));
    let accepted = 0, rejected = 0;
    const findings = report.findings.map((f) => {
      const p = byId.get(f.id);
      if (!p) return f;
      const err = validatePolish(f, p);
      if (err) { rejected++; return f; }
      accepted++;
      return { ...f, title: p.title.trim(), interpretation: p.interpretation.trim(), action: p.action.trim() };
    });
    logSafe('llm.polish', { model, accepted, rejected });
    return accepted ? { ...report, findings, engine: { ...report.engine, llm: true } } : report;
  } catch (e) {
    logSafe('llm.error', { error: e instanceof Error ? e.name : 'unknown' });
    return report;
  }
}
