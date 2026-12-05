// The venue directory, venue communities, and the court list used to tag posts and pick favourite courts.
import type { HttpClient } from '@/core/http/HttpClient';
import type { Court, Venue, VenueCommunity, VenueListItem, VenueReportField } from './types';

export class VenuesApi {
  constructor(private readonly http: HttpClient) {}

  readonly venues = (q = '', city = '', joined = false) =>
    this.http.request<{ venues: VenueListItem[]; cities: { city: string; n: number }[]; suggested: Court[]; isAdmin: boolean }>('GET', `/api/venues?${new URLSearchParams({ q, city, ...(joined ? { joined: '1' } : {}) })}`);
  readonly venue = (id: string) => this.http.request<{ venue: Venue & { community: VenueCommunity } }>('GET', `/api/venues/${id}`);
  readonly venueJoin = (id: string) => this.http.request<{ conversationId: string; joined: true }>('POST', `/api/venues/${id}/join`);
  readonly venueLeave = (id: string) => this.http.request<{ joined: false }>('POST', `/api/venues/${id}/leave`);
  readonly venueMute = (id: string, muted: boolean) => this.http.request<{ muted: boolean }>('POST', `/api/venues/${id}/mute`, { muted });
  readonly venueReport = (id: string, field: VenueReportField, note?: string) => this.http.request<{ ok: true }>('POST', `/api/venues/${id}/report`, { field, note });
  readonly venueSuggest = (name: string, city?: string, note?: string) =>
    this.http.request<{ venue: Court & { status: string }; existing?: boolean }>('POST', '/api/venues/suggest', { name, city, note });
  readonly courts = (q: string) => this.http.request<{ courts: Court[] }>('GET', `/api/courts?q=${encodeURIComponent(q)}`);
  readonly suggestCourt = (name: string, city?: string) => this.http.request<{ court: Court }>('POST', '/api/courts/suggest', { name, city });
}
