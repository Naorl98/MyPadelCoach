import { z } from 'zod';
import type { Finding, Observation } from './types';

const role = z.enum(['me', 'partner', 'opp1', 'opp2']);
const nonEmpty = z.string().trim().min(1).max(600);

export const FindingSchema = z.object({
  id: z.string().min(1),
  videoId: z.string().min(1),
  pointId: z.string().nullable(),
  type: z.string().min(1),
  kind: z.enum(['positive', 'adjustment', 'context']),
  roles: z.array(role).min(1),
  start: z.number().finite().nonnegative(),
  end: z.number().finite().nonnegative(),
  evidence: z.object({ start: z.number().finite().nonnegative(), end: z.number().finite().nonnegative() }),
  moments: z.array(z.object({ phase: z.enum(['before', 'during', 'after']), t: z.number().finite().nonnegative(), text: nonEmpty, observationId: z.string().optional() })).min(1),
  title: nonEmpty,
  interpretation: nonEmpty,
  alternative: nonEmpty.nullable(),
  action: nonEmpty,
  drill: nonEmpty.nullable(),
  confidence: z.enum(['high', 'medium', 'low']),
  missingEvidence: z.array(nonEmpty),
  observationIds: z.array(z.string()).min(1),
  focus: z.array(z.enum(['positioning', 'recovery', 'footwork', 'coordination'])),
  score: z.number().finite(),
});

export type ValidationResult = { ok: true } | { ok: false; errors: string[] };

/**
 * A finding is accepted only if it is structurally valid AND consistent with the computed data:
 *  - every referenced observation exists, and every role it names was actually tracked in those observations;
 *  - intervals are ordered and lie within the source video;
 *  - every moment lies within the evidence interval (+tolerance) and references a known observation.
 */
export function validateFinding(f: Finding, duration: number, observations: Observation[]): ValidationResult {
  const errors: string[] = [];
  const p = FindingSchema.safeParse(f);
  if (!p.success) errors.push(...p.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  const eps = 0.05;
  if (f.start > f.end) errors.push('start after end');
  if (f.evidence.start > f.evidence.end) errors.push('evidence start after end');
  if (f.end > duration + eps || f.evidence.end > duration + eps) errors.push('interval beyond video duration');
  if (f.evidence.start > f.start + eps) errors.push('evidence starts after the finding');
  if (f.evidence.end < Math.min(f.end, f.evidence.start + 6) - eps) errors.push('evidence too short to show the finding');
  const byId = new Map(observations.map((o) => [o.id, o]));
  const rolesSeen = new Set<string>();
  for (const id of f.observationIds) {
    const o = byId.get(id);
    if (!o) errors.push(`unknown observation ${id}`);
    else o.roles.forEach((r) => rolesSeen.add(r));
  }
  for (const r of f.roles) if (!rolesSeen.has(r)) errors.push(`role ${r} not supported by observations`);
  for (const m of f.moments) {
    if (m.t < f.start - 6 || m.t > f.end + 3 || m.t > duration + eps) errors.push(`moment at ${m.t} outside the finding`);
    if (m.observationId && !byId.has(m.observationId)) errors.push(`moment references unknown observation ${m.observationId}`);
  }
  return errors.length ? { ok: false, errors } : { ok: true };
}
