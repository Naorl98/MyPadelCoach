// Racket listings: browsing, the seller's own listings, editing, photos, publishing and selling.
import type { HttpClient } from '@/core/http/HttpClient';
import type { UploadService } from '@/core/upload/UploadService';
import type { Angle, Listing, ListingIn, Shape } from './types';

export class MarketApi {
  /**
   * A listing changed on the server. Announced here, not by the screen that asked: a save that lands after the
   * member has moved on (to the listing page, the marketplace, "my listings") still refreshes what they look at.
   */
  private readonly listeners = new Set<(id: string) => void>();

  constructor(private readonly http: HttpClient, private readonly uploads: UploadService) {}

  /** Calls `f` whenever a listing changes (any listing when `id` is omitted). Returns the unsubscribe function. */
  readonly onListingChanged = (f: () => void, id?: string): (() => void) => {
    const h = (changedId: string) => { if (!id || changedId === id) f(); };
    this.listeners.add(h);
    return () => { this.listeners.delete(h); };
  };

  readonly market = (cursor: string | null, q: string, shape: Shape | '') =>
    this.http.request<{ listings: Listing[]; next: string | null }>('GET', `/api/market?${new URLSearchParams({ ...(cursor ? { cursor } : {}), ...(q ? { q } : {}), ...(shape ? { shape } : {}) })}`);
  readonly marketMine = () => this.http.request<{ listings: Listing[] }>('GET', '/api/market/mine');
  readonly listing = (id: string) => this.http.request<{ listing: Listing }>('GET', `/api/market/${id}`);
  readonly createListing = (b: ListingIn) => this.http.request<{ listing: Listing }>('POST', '/api/market', b);
  readonly patchListing = (id: string, b: ListingIn) => this.http.request<{ listing: Listing }>('PATCH', `/api/market/${id}`, b).then(this.changed(id));
  /**
   * `uri`: a JPEG already prepared on the device (lib/photo toJpeg). `onProgress` gets 0..1. Not announced as a
   * change: the editor uploading the photo already shows it, and a reload there would interrupt the other uploads.
   */
  readonly putListingPhoto = (id: string, angle: Angle, uri: string, onProgress?: (fraction: number) => void) =>
    this.uploads.putFile<{ angle: Angle; url: string }>(`/api/market/${id}/photos/${angle}`, { uri }, 'image/jpeg', { onProgress: onProgress && ((sent, total) => onProgress(total > 0 ? sent / total : 0)) });
  readonly deleteListingPhoto = (id: string, angle: Angle) => this.http.request<{ ok: true }>('DELETE', `/api/market/${id}/photos/${angle}`).then(this.changed(id));
  readonly listingAct = (id: string, act: 'publish' | 'sold' | 'unpublish') => this.http.request<{ status: Listing['status'] }>('POST', `/api/market/${id}/${act}`).then(this.changed(id));
  readonly deleteListing = (id: string) => this.http.request<{ ok: true }>('DELETE', `/api/market/${id}`).then(this.changed(id));

  private changed(id: string) {
    return <T,>(r: T): T => { for (const f of [...this.listeners]) f(id); return r; };
  }
}
