import type { Identity, PlayerSlot, PlayEvidence, PointSpec } from './types';

/**
 * The four roles from two choices. "This is me" and "this is my partner" name two player slots; the other
 * pair are the opponents. A slot that does not exist stays empty: a missing player is never replaced by
 * somebody else.
 */
export function identityFromSlots(players: PlayerSlot[], me: string, partner: string | null): Identity {
  const of = (slot: string | null) => players.find((p) => p.slot === slot)?.tracks ?? [];
  const mine = players.find((p) => p.slot === me);
  const opp = mine ? players.filter((p) => p.side !== mine.side) : [];
  return { me: of(me), partner: partner && partner !== me ? of(partner) : [], opp1: opp[0]?.tracks ?? [], opp2: opp[1]?.tracks ?? [] };
}

/** The other player on the same side of the net, if one was found. */
export function partnerOf(players: PlayerSlot[], me: string): string | null {
  const mine = players.find((p) => p.slot === me);
  return players.find((p) => mine && p.side === mine.side && p.slot !== me)?.slot ?? null;
}

/**
 * A stored point as the engine sees it. It counts as play when a person set or confirmed it, or when the
 * exchange detector (evidence v2) supported it; in the second case only the checked finding categories are
 * issued (`auto`). AUTO_CONFIRM_POINTS is the older operator switch for the v1 movement check and stays off.
 */
export function specOf(env: { AUTO_CONFIRM_POINTS?: string }, p: { id: string; idx: number; start_s: number; end_s: number; source: string; play_json?: string | null }): PointSpec {
  let play: PlayEvidence | null = null;
  try { play = p.play_json ? (JSON.parse(p.play_json) as PlayEvidence) : null; } catch { play = null; }
  const byEvidence = play?.v === 2 && play.status === 'supported';
  const confirmed = p.source === 'user' || byEvidence || (env.AUTO_CONFIRM_POINTS === 'on' && play?.status === 'corroborated');
  return { id: p.id, idx: p.idx, start: p.start_s, end: p.end_s, confirmed, auto: confirmed && p.source !== 'user', play };
}
