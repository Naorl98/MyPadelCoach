// Browser preview of the 360° view: the same bundled page in an iframe, driven by the same messages.
import { createElement, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { Angle } from '../../../web/src/shared/rackets';
import { VIEWER_HTML } from '../generated/viewerHtml';
import { themedViewer, useViewerInit, type Viewer360Props } from './viewerInit';

const HTML = themedViewer(VIEWER_HTML);

export default function Viewer360({ listing, width, onOpenPhoto, onUnavailable }: Viewer360Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [booted, setBooted] = useState(false);
  const [height, setHeight] = useState(width + 220);
  const init = useViewerInit(listing, onUnavailable);

  useEffect(() => {
    const h = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const m = e.data as { type?: string; h?: number; angle?: Angle; reason?: string };
      if (m.type === 'boot') setBooted(true);
      else if (m.type === 'height' && m.h) setHeight(Math.max(width, Math.min(m.h, width + 900)));
      else if (m.type === 'open' && m.angle) onOpenPhoto(m.angle);
      else if (m.type === 'unavailable') onUnavailable(m.reason ?? 'load');
    };
    window.addEventListener('message', h);
    return () => window.removeEventListener('message', h);
  }, [width, onOpenPhoto, onUnavailable]);
  useEffect(() => {
    if (booted && init) (frame.current?.contentWindow as unknown as { __viewer: (i: unknown) => void } | null)?.__viewer(JSON.parse(init));
  }, [booted, init]);

  return <View style={{ width, height }}>{createElement('iframe', { ref: frame, srcDoc: HTML, title: '360', style: { border: 0, width: '100%', height: '100%', background: 'transparent' } })}</View>;
}
