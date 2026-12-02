import type { ReactElement } from 'react';
import { fill } from '../i18n';
import { useX } from '../strings';

export type Tab = 'coach' | 'profile' | 'feed' | 'chat';
/** Tabs are listed here once their core flows work; a tab that is not listed does not exist for users. */
export const TABS: Tab[] = ['coach', 'profile', 'feed', 'chat'];
export const TAB_HREF: Record<Tab, string> = { coach: '#/', profile: '#/profile', feed: '#/feed', chat: '#/chat' };

const ICON: Record<Tab, ReactElement> = {
  // a padel court seen from above: the frame, the net, the two service lines
  coach: <><rect x="5" y="3" width="14" height="18" rx="1.5" /><path d="M5 12h14M5 7.5h14M5 16.5h14M12 7.5v9" /></>,
  profile: <><circle cx="12" cy="8" r="3.6" /><path d="M4.5 20.5c1.2-4 4-5.6 7.5-5.6s6.3 1.6 7.5 5.6" /></>,
  feed: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M10.2 9.2v5.6l4.8-2.8z" /></>,
  chat: <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5z" />,
};

export function Nav({ active, unread }: { active: Tab | null; unread: number }) {
  const x = useX();
  if (TABS.length < 2) return null;
  return (
    <nav className="tabbar" aria-label={x.navLabel}>
      {TABS.map((tab) => (
        <a key={tab} href={TAB_HREF[tab]} className={`tab ${active === tab ? 'on' : ''}`} aria-current={active === tab ? 'page' : undefined}>
          <span className="tabicon">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICON[tab]}</svg>
            {tab === 'chat' && unread > 0 && <span className="badge" aria-label={fill(x.unread, { n: unread })}>{unread > 99 ? '99+' : unread}</span>}
          </span>
          <span className="tablabel">{x.tabs[tab]}</span>
        </a>
      ))}
    </nav>
  );
}
