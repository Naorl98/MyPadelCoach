// Members' profiles, follows and the level estimate. Other features import from here only.
import { http, uploads } from '@/core/services';
import { ProfileApi } from './ProfileApi';

export { ProfileApi };
export type * from './types';
export const profileApi = new ProfileApi(http, uploads);
