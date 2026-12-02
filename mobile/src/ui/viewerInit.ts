// What both forms of the 360° view (native web view, browser preview) share: the props, and the data handed to the page.
import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import type { Listing } from '../../../web/src/client/api';
import { ANGLES, type Angle } from '../../../web/src/shared/rackets';
import { useApp } from '../lib/app';
import { dataUrl } from '../lib/photo';

export interface Viewer360Props { listing: Listing; width: number; onOpenPhoto: (a: Angle) => void; onUnavailable: (reason: string) => void }

/** What the page is told: the photos as data: URLs, the stated shape, the strings, the direction. */
export function useViewerInit(listing: Listing, onUnavailable: (reason: string) => void) {
  const { x, rtl } = useApp();
  const [urls, setUrls] = useState<Record<Angle, string> | null>(null);
  const key = ANGLES.map((a) => listing.photos[a]).join('|');
  useEffect(() => {
    let live = true;
    setUrls(null);
    Promise.all(ANGLES.map((a) => dataUrl(listing.photos[a]!))).then(
      (list) => { if (live) setUrls(Object.fromEntries(ANGLES.map((a, i) => [a, list[i]])) as Record<Angle, string>); },
      () => { if (live) onUnavailable('load'); },
    );
    return () => { live = false; };
  }, [key]);
  const [reduceMotion, setReduce] = useState(false);
  useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then(setReduce, () => undefined); }, []);
  return useMemo(() => (urls ? JSON.stringify({ urls, shape: listing.shape, s: { ...x.market.v3, hintMouse: '', angles: x.market.angles }, rtl, reduceMotion }) : null), [urls, listing.shape, x, rtl, reduceMotion]);
}
