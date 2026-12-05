// Venues (padel centres) and their communities. `Court` is the short form used by other features (feed tags,
// favourite courts, game cards); `Venue` is the full record members see.

export interface Court { id: string; name: string; city: string | null; status?: 'active' | 'suggested' }

export interface VenueCommunity { id: string | null; members: number; joined: boolean; banned: boolean; muted: boolean; unread: number; openGames: number }
export type VenueDetailKey = 'address' | 'phone' | 'website' | 'booking_url' | 'booking_app_url' | 'location';
/** A venue as members see it: a field nobody verified is null, so every action shown has a checked destination. */
export interface Venue {
  id: string; name: string; nameHe: string | null; nameEn: string | null; city: string | null; description: string | null; closed: boolean; courtsN: number | null;
  address: string | null; location: { lat: number; lng: number } | null; phone: string | null; phoneHref: string | null;
  website: string | null; bookingUrl: string | null; bookingAppUrl: string | null;
  /** 'book': a link that books a court here ("הזמנת מגרש"). 'site': only the venue's website is known ("לאתר המתחם"). */
  booking: 'book' | 'site' | null;
  details: Partial<Record<VenueDetailKey, { source: string; verifiedAt: number | null; /** the booking system serves several branches */ shared?: boolean }>>;
  attribution: 'osm' | null;
}
export interface VenueListItem { id: string; name: string; nameHe: string | null; nameEn: string | null; city: string | null; address: string | null; closed: boolean; community: VenueCommunity }
export type VenueReportField = 'phone' | 'address' | 'booking' | 'website' | 'closed' | 'other';
