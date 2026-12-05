// The highlight reel. Switched off in the app (config.features.reels). Other features import from here only.
import { http } from '@/core/services';
import { ReelsApi } from './ReelsApi';

export { ReelsApi };
export type * from './types';
export const reelsApi = new ReelsApi(http);
