// Video analysis. Switched off in the app (config.features.coach). Other features import from here only.
import { http } from '@/core/services';
import { CoachApi } from './CoachApi';

export { CoachApi };
export type * from './types';
export const coachApi = new CoachApi(http);
