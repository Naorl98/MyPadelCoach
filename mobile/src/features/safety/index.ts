// Reports and blocks. Other features import from here only.
import { http } from '@/core/services';
import { SafetyApi } from './SafetyApi';

export { SafetyApi };
export type * from './types';
export const safetyApi = new SafetyApi(http);
