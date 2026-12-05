// Signing in and the account. Other features import from here only.
import { http } from '@/core/services';
import { AuthApi } from './AuthApi';

export { AuthApi };
export type * from './types';
export const authApi = new AuthApi(http);
