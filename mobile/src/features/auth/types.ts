// Signing in, and the account itself (address, password, devices, deletion).
import type { Me } from '@/features/profile/types';

/** Who is looking at the app: nobody signed in, an account that still has to verify its address, or a member. */
export type Who =
  | { state: 'none'; deviceAnalyses: number; mailAvailable: boolean }
  | { state: 'unverified'; email: string | null; displayName: string | null; mailAvailable: boolean; codeSent: boolean; resendIn: number }
  | ({ state: 'verified' } & Me);

/** A signed-in device, as listed under "connected devices". */
export interface SessionItem { id: number; current: boolean; label: string | null; createdAt: number; lastSeenAt: number }
