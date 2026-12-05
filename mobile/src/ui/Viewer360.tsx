// The 360° racket view on the native listing screen. It is the website's viewer, bundled into one page
// (src/generated/viewerHtml.ts) and shown in a web view that never talks to the network: the app downloads the
// five photos with the member's session and hands them to the page. One finger turns and tilts, two fingers
// zoom; the page tells the app which original photo to open.
import { useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import { View } from 'react-native';
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import type { Angle } from '../../../web/src/shared/rackets';
import { VIEWER_HTML } from '../generated/viewerHtml';
import { themedViewer, useViewerInit, type Viewer360Props } from './viewerInit';

const HTML = themedViewer(VIEWER_HTML);

// the library's class typing does not resolve under this React version; its props type does
const Web = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebView> }>;

export default function Viewer360({ listing, width, onOpenPhoto, onUnavailable }: Viewer360Props) {
  const ref = useRef<WebView>(null);
  const [booted, setBooted] = useState(false);
  const [height, setHeight] = useState(width + 220);
  const init = useViewerInit(listing, onUnavailable);

  useEffect(() => { if (booted && init) ref.current?.injectJavaScript(`window.__viewer(${init}); true;`); }, [booted, init]);

  const onMessage = (e: WebViewMessageEvent) => {
    let m: { type?: string; h?: number; angle?: Angle; reason?: string };
    try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (m.type === 'boot') setBooted(true);
    else if (m.type === 'height' && m.h) setHeight(Math.max(width, Math.min(m.h, width + 900)));
    else if (m.type === 'open' && m.angle) onOpenPhoto(m.angle);
    else if (m.type === 'unavailable') onUnavailable(m.reason ?? 'load');
  };

  return (
    <View style={{ width, height }}>
      <Web ref={ref} originWhitelist={['*']} source={{ html: HTML, baseUrl: 'https://viewer.vibora.invalid/' }} onMessage={onMessage}
        javaScriptEnabled domStorageEnabled={false} scrollEnabled={false} bounces={false} overScrollMode="never" nestedScrollEnabled={false}
        setBuiltInZoomControls={false} androidLayerType="hardware" automaticallyAdjustContentInsets={false} contentInsetAdjustmentBehavior="never"
        // the page is self-contained: it may not navigate anywhere or load anything from the network
        onShouldStartLoadWithRequest={(r) => r.url.startsWith('https://viewer.vibora.invalid/') || r.url === 'about:blank'}
        onContentProcessDidTerminate={() => onUnavailable('context_lost')} onRenderProcessGone={() => onUnavailable('context_lost')}
        style={{ flex: 1, backgroundColor: 'transparent' }} />
    </View>
  );
}
