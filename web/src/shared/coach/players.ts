import type { Identity, PlayerSlot } from './types';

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
