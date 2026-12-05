// The icons of the bottom bar, drawn as code so they stay sharp and take the colour of their state. The same
// drawings as the website's bar (web/src/client/components/Nav.tsx): a 24 box, round line ends.
import type { ReactNode } from 'react';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

export type TabIcon = 'feed' | 'coach' | 'market' | 'chat' | 'plus' | 'lock';
interface Props { name: TabIcon; size?: number; color: string; /** what is behind the icon: the price tag is filled with it so it covers the handle */ under?: string; strokeWidth?: number }

/** A padel racket: round head, drilled holes, short handle. */
const racket = (
  <>
    <Circle cx={9.5} cy={8.5} r={6} />
    <Path d="M7.3 6.6h.01M11.7 6.6h.01M9.5 8.8h.01M7.3 11h.01M11.7 11h.01" strokeWidth={2} />
    <Path d="M9.5 14.5V21" strokeWidth={2.6} />
  </>
);

export function Icon({ name, size = 24, color, under = 'none', strokeWidth = 1.7 }: Props) {
  let body: ReactNode;
  if (name === 'feed') body = <><Rect x={3.5} y={4.5} width={17} height={15} rx={2.5} /><Path d="M10.2 9.2v5.6l4.8-2.8z" /></>;
  // a padel court seen from above: the frame, the net, the two service lines
  else if (name === 'coach') body = <><Rect x={5} y={3} width={14} height={18} rx={1.5} /><Path d="M5 12h14M5 7.5h14M5 16.5h14M12 7.5v9" /></>;
  // the racket with a sale price tag tied to its handle
  else if (name === 'market') body = (
    <>
      {racket}
      <Path d="M10.8 17.4c1.5 0 2.5-.5 3.5-1.5" strokeWidth={1.2} />
      <Path d="M14.1 14.6l3.3-3.4h4.1v4.1l-3.4 3.3a1 1 0 0 1-1.4 0l-2.6-2.6a1 1 0 0 1 0-1.4z" strokeWidth={1.4} fill={under} />
      <Path d="M19.3 13.4h.01" strokeWidth={1.8} />
    </>
  );
  else if (name === 'chat') body = <Path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5z" />;
  else if (name === 'lock') body = <><Rect x={5} y={10.5} width={14} height={10} rx={2} /><Path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>;
  else body = <Path d="M12 5v14M5 12h14" strokeWidth={2.4} />;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <G stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" fill="none">{body}</G>
    </Svg>
  );
}
