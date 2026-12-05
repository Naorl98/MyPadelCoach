// The fixed bottom bar: its order, which items show, and the one rule that decides which edge the order starts from.
import type { Features } from '@/core/config/config';

/** The items of the bar in reading order: the first one sits where reading starts. `upload` is the centred plus. */
export const TAB_ORDER = ['market', 'coach', 'upload', 'feed', 'chat'] as const;
export type TabName = (typeof TAB_ORDER)[number];

/** The items shown in this build: `coach` only while video analysis is switched on. */
export const visibleTabs = (features: Pick<Features, 'coach'>): TabName[] => TAB_ORDER.filter((t) => t !== 'coach' || features.coach);

/**
 * The bar is always laid out left to right (its style fixes `direction: 'ltr'`), so the language chosen in the app is
 * the only thing that reverses it: Hebrew starts at the right edge, English at the left.
 */
export const barRow = (rtl: boolean): 'row' | 'row-reverse' => (rtl ? 'row-reverse' : 'row');

/** What the eye meets from the left edge to the right edge of the screen. */
export const visualOrder = (rtl: boolean, tabs: readonly TabName[] = TAB_ORDER): TabName[] => (rtl ? [...tabs].reverse() : [...tabs]);
