// The feed: posts, likes, comments. Other features import from here only.
import { http, uploads } from '@/core/services';
import { FeedApi } from './FeedApi';

export { FeedApi };
export type * from './types';
export const feedApi = new FeedApi(http, uploads);
