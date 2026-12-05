// Second-hand racket listings.
import type { Angle } from '@/legacy/shared/rackets';

export type { Angle };
export type Shape = 'round' | 'teardrop' | 'diamond' | 'unknown';
export type Condition = 'new' | 'like_new' | 'good' | 'fair' | 'worn';
export interface Listing {
  id: string; mine: boolean; status: 'draft' | 'published' | 'sold';
  brand: string; model: string; shape: Shape | null; priceIls: number | null; description: string;
  condition: Condition | null; damage: 'none_known' | 'has' | null; damageNote: string;
  matchesKind: 'exact' | 'approx' | 'unknown' | null; matchesN: number | null;
  seller: { username: string; name: string; avatarUrl: string | null };
  /** addresses usable as image sources (with the session); null when the angle is missing */
  photos: Record<Angle, string | null>;
  /** `missingFields` is only filled for the owner */
  missingPhotos: Angle[]; missingFields: string[];
  createdAt: number; publishedAt: number | null; soldAt: number | null;
}
export type ListingIn = Partial<Pick<Listing, 'brand' | 'model' | 'shape' | 'priceIls' | 'description' | 'condition' | 'damage' | 'damageNote' | 'matchesKind' | 'matchesN'>>;
