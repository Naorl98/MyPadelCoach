// Conversations, messages and match proposals. Other features import from here only.
import { http } from '@/core/services';
import { ChatApi } from './ChatApi';

export { ChatApi };
export type * from './types';
export const chatApi = new ChatApi(http);
