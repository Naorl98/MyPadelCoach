// Estimated padel level from a short self-assessment. Basis and sources: docs/level.md.
// Scale: 1.0-7.0 in half steps, the NTRP-style scale most padel rating systems use or map to.
// A questionnaire cannot establish competition level, so its estimate stops at 5.0.

export const SKILLS = ['experience', 'consistency', 'glass', 'net', 'pair'] as const;
export type Skill = (typeof SKILLS)[number];
/** Each answer is an index 0-4; index i corresponds to this level. */
export const ANSWER_LEVEL = [1.0, 2.0, 3.0, 4.0, 5.0];
export const QUESTIONNAIRE_MAX = 5.0;
export type Answers = Record<Skill, number>;

export interface LevelResult {
  level: number;
  /** level each answer points to */
  bySkill: Record<Skill, number>;
  /** the skill to practise first: the lowest answer; technique before experience on a tie */
  priority: Skill;
  /** skills answered at least one full level above the estimate */
  strengths: Skill[];
  source: 'questionnaire';
  /** video evidence is not used yet: the count is shown so the rating never claims more than it has */
  clips: 0;
}

const PRIORITY_ORDER: Skill[] = ['glass', 'net', 'pair', 'consistency', 'experience'];

export function validAnswers(a: unknown): a is Answers {
  return !!a && typeof a === 'object' && SKILLS.every((k) => Number.isInteger((a as Answers)[k]) && (a as Answers)[k] >= 0 && (a as Answers)[k] <= 4);
}

export function estimateLevel(a: Answers): LevelResult {
  const bySkill = Object.fromEntries(SKILLS.map((k) => [k, ANSWER_LEVEL[a[k]]])) as Record<Skill, number>;
  const mean = SKILLS.reduce((s, k) => s + bySkill[k], 0) / SKILLS.length;
  // round down to the half step: a self-assessment should not round a player up
  const level = Math.min(QUESTIONNAIRE_MAX, Math.max(1, Math.floor(mean * 2 + 1e-9) / 2));
  const low = Math.min(...SKILLS.map((k) => bySkill[k]));
  const priority = PRIORITY_ORDER.find((k) => bySkill[k] === low)!;
  return { level, bySkill, priority, strengths: SKILLS.filter((k) => bySkill[k] >= level + 1), source: 'questionnaire', clips: 0 };
}
