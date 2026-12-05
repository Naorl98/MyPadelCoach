// Reporting content and blocking members, used by the feed, chat and the marketplace.

export type ReportReason = 'privacy' | 'abuse' | 'spam' | 'other';
/** What a member can flag for review: posts, comments and listings (flag) or messages and members (report). */
export type FlagTarget = 'post' | 'comment' | 'listing';
export type ReportTarget = 'message' | 'user';
