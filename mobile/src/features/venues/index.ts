// The venue directory and venue communities. Other features import from here only.
import { http } from '@/core/services';
import { VenuesApi } from './VenuesApi';

export { VenuesApi };
export type * from './types';
export const venuesApi = new VenuesApi(http);
