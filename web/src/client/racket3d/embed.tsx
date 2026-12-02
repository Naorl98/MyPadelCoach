// The 360° viewer as a page of its own, for the native app's listing screen. The app loads this page into a
// web view that has no network access of its own to the photos: the app downloads the five photos with the
// member's session and hands them over as data: URLs, so the viewer never needs a web sign-in. Messages:
//   app -> page   window.__viewer({ urls, shape, s, rtl, reduceMotion })
//   page -> app   { type: 'boot' } | { type: 'height', h } | { type: 'open', angle } | { type: 'unavailable', reason }
import { createRoot } from 'react-dom/client';
import Viewer, { type ViewerProps } from './Viewer';

type Init = Pick<ViewerProps, 'urls' | 'shape' | 's' | 'reduceMotion'> & { rtl: boolean };
const post = (m: Record<string, unknown>) => {
  const rn = (window as unknown as { ReactNativeWebView?: { postMessage: (s: string) => void } }).ReactNativeWebView;
  if (rn) rn.postMessage(JSON.stringify(m));
  else if (window.parent !== window) window.parent.postMessage(m, '*');
};

const root = createRoot(document.getElementById('root')!);
(window as unknown as { __viewer: (i: Init) => void }).__viewer = (i) => {
  document.documentElement.dir = i.rtl ? 'rtl' : 'ltr';
  document.documentElement.lang = i.rtl ? 'he' : 'en';
  root.render(<Viewer urls={i.urls} shape={i.shape} s={i.s} reduceMotion={i.reduceMotion} onOpenPhoto={(angle) => post({ type: 'open', angle })} onUnavailable={(reason) => post({ type: 'unavailable', reason })} />);
};
new ResizeObserver(() => post({ type: 'height', h: Math.ceil(document.documentElement.scrollHeight) })).observe(document.body);
post({ type: 'boot' });
