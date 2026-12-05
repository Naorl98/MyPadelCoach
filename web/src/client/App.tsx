import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, Me, Who } from './api';
import { AuthFlow } from './pages/Auth';
import { MeCtx } from './me';
import { Join, Recover, ResetPassword } from './pages/AccountLinks';
import { LevelPage } from './pages/Level';
import { ChatHome, Conversation, NewChat, SharePick } from './pages/Chat';
import { Compose } from './pages/Compose';
import { Feed } from './pages/Feed';
import { PostPage } from './pages/PostPage';
import { Profile, UserList, UserPage } from './pages/Profile';
import { ReelEditor } from './pages/Reel';
import { VenueAdminPage, VenuePage, VenuesHome } from './pages/Venues';
import { AccountPage, BlockedPage, DeleteAccount, Goodbye, LegalPage, RequestsPage, SessionsPage, Settings, SupportPage } from './pages/Settings';
import type { LegalDoc } from './api';
import { applyLocale, detectLocale, DICTS, I18n, Locale } from './i18n';
import { AvatarMenu, HomeLink, Nav, Tab, Wordmark } from './components/Nav';
import { ListingPage, MarketHome, MarketMine } from './pages/Market';
import { ListingEditor } from './pages/MarketEdit';
import { Coach } from './pages/Coach';
import { NewAnalysis } from './pages/NewAnalysis';
import { VideoPage } from './pages/VideoPage';

export function navigate(hash: string) { location.hash = hash; }
/** Change the address in place, without a new history entry and without scrolling to the top (a draft that just got its id). */
export function replaceRoute(hash: string) { history.replaceState(null, '', `#${hash}`); dispatchEvent(new Event('ra-route')); }

function useRoute() {
  const [h, setH] = useState(location.hash);
  useEffect(() => {
    const f = () => { setH(location.hash); window.scrollTo(0, 0); };
    const quiet = () => setH(location.hash);
    addEventListener('hashchange', f);
    addEventListener('ra-route', quiet);
    return () => { removeEventListener('hashchange', f); removeEventListener('ra-route', quiet); };
  }, []);
  return h.replace(/^#/, '').replace(/\?.*$/, '') || '/';
}

/** Which tab a route belongs to; inner pages keep their tab selected. */
function tabOf(route: string): Tab | null {
  const seg = route.split('/')[1] ?? '';
  if (seg === '' || seg === 'feed' || seg === 'p' || seg === 'post') return 'feed';
  if (seg === 'coach' || seg === 'new' || seg === 'v' || seg === 'level' || seg === 'join') return 'coach';
  if (seg === 'market') return 'market';
  if (seg === 'chat') return 'chat';
  return null; // profile, settings and other members' pages live behind the avatar menu
}

export function App() {
  const initialLocale = useMemo(detectLocale, []);
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  useEffect(() => applyLocale(locale), [locale]);
  // the language selector in the settings switches the interface at once
  useEffect(() => { const f = (e: Event) => setLocaleState((e as CustomEvent<Locale>).detail); addEventListener('mpc-locale', f); return () => removeEventListener('mpc-locale', f); }, []);
  // the account was deleted: one last screen, then the entry screen
  const [goodbye, setGoodbye] = useState(false);
  useEffect(() => { const f = () => setGoodbye(true); addEventListener('mpc-account-deleted', f); return () => removeEventListener('mpc-account-deleted', f); }, []);
  const route = useRoute();
  const t = DICTS[locale];
  const tab = tabOf(route);
  const vm = /^\/v\/(v_[a-z0-9]+)$/.exec(route);
  const [who, setWho] = useState<Who | null>(null);
  const [offline, setOffline] = useState(false);
  const me: Me | null = who?.state === 'verified' ? who : null;
  const reload = useCallback(() => api.who().then((w) => { setWho(w); setOffline(false); return w.state === 'verified' ? (w as Me) : null; }).catch(() => { setOffline(true); return null; }), []);
  useEffect(() => { reload(); }, [reload]);
  // the server ended the session (signed out elsewhere, expired): back to the entry screen
  useEffect(() => { const f = () => { reload(); }; addEventListener('mpc-signed-out', f); return () => removeEventListener('mpc-signed-out', f); }, [reload]);
  // an on-screen keyboard is open: the tab bar steps aside so the field being typed in is not squeezed
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const f = () => setKeyboard(window.innerHeight - vv.height > 150 && /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? ''));
    vv.addEventListener('resize', f);
    return () => vv.removeEventListener('resize', f);
  }, []);
  const one = (re: RegExp) => re.exec(route)?.[1];
  // unread badge: asked for when the app opens, when it becomes visible again, on navigation, and at a slow interval while visible
  const [unread, setUnread] = useState(0);
  const registered = !!me;
  const refreshUnread = useCallback(() => { if (registered && document.visibilityState === 'visible') api.unread().then((r) => setUnread(r.unread + r.requests)).catch(() => undefined); }, [registered]);
  useEffect(() => {
    if (!registered) { setUnread(0); return; }
    refreshUnread();
    const timer = setInterval(refreshUnread, 60_000);
    document.addEventListener('visibilitychange', refreshUnread);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refreshUnread); };
  }, [registered, refreshUnread]);
  useEffect(() => { if (!route.startsWith('/chat')) refreshUnread(); }, [route, refreshUnread]);
  const venueId = one(/^\/chat\/venues\/(c_[A-Za-z0-9_]+)$/);
  const convId = one(/^\/chat\/(t_[a-z0-9]+)$/), chatTo = one(/^\/chat\/to\/([^/]+)$/), sharePost = one(/^\/chat\/share\/(p_[a-z0-9]+)$/);
  const composeFrom = /^\/post\/new\/(v_[a-z0-9]+)(?:\/([\d.]+)-([\d.]+))?$/.exec(route);
  const postId = one(/^\/p\/(p_[a-z0-9]+)$/);
  const resetTok = one(/^\/account\/reset\/([\w-]+)$/), joinTok = one(/^\/join\/([\w-]+)$/), uname = one(/^\/u\/([^/]+)$/);
  const ulist = /^\/u\/([^/]+)\/(followers|following)$/.exec(route);
  const legalDoc = one(/^\/settings\/legal\/(terms|privacy|community|accessibility)$/) as LegalDoc | undefined;
  const listingId = one(/^\/market\/(l_[a-z0-9]+)$/), listingEdit = one(/^\/market\/(l_[a-z0-9]+)\/edit$/);
  const top = ['/', '/feed', '/coach', '/market', '/chat'].includes(route);
  // where "back" leads when there is no history to go back to: the home of the tab this page belongs to
  const home = tab === 'coach' ? '/coach' : tab === 'market' ? '/market' : tab === 'chat' ? '/chat' : '/';
  let page;
  if (vm) page = <VideoPage key={vm[1]} id={vm[1]} />;
  else if (route === '/new') page = <NewAnalysis />;
  else if (route === '/profile') page = <Profile />;
  else if (route === '/profile/edit') page = <Profile edit />;
  else if (route === '/profile/reel') page = <ReelEditor />;
  else if (route === '/settings') page = <Settings />;
  else if (route === '/settings/account') page = <AccountPage />;
  else if (route === '/settings/requests') page = <RequestsPage />;
  else if (route === '/settings/blocked') page = <BlockedPage />;
  else if (route === '/settings/sessions') page = <SessionsPage />;
  else if (route === '/settings/delete') page = <DeleteAccount />;
  else if (route === '/settings/support') page = <SupportPage />;
  else if (legalDoc) page = <LegalPage key={legalDoc} doc={legalDoc} />;
  else if (ulist) page = <UserList key={route} username={decodeURIComponent(ulist[1])} kind={ulist[2] as 'followers' | 'following'} />;
  else if (route === '/level') page = <LevelPage />;
  else if (route === '/coach') page = <Coach />;
  else if (route === '/market') page = <MarketHome />;
  else if (route === '/market/mine') page = <MarketMine />;
  // one editor for a new listing and an existing one, in the same place in the tree: a new draft keeps its form when it gets an id
  else if (route === '/market/new' || listingEdit) page = <ListingEditor id={listingEdit} />;
  else if (listingId) page = <ListingPage key={listingId} id={listingId} />;
  else if (route === '/post/new') page = <Compose />;
  else if (composeFrom) page = <Compose videoId={composeFrom[1]} initial={composeFrom[2] ? { start: Number(composeFrom[2]), end: Number(composeFrom[3]) } : undefined} />;
  else if (postId) page = <PostPage id={postId} />;
  else if (route === '/chat') page = <ChatHome onSeen={refreshUnread} />;
  else if (route === '/chat/new') page = <NewChat />;
  else if (route === '/chat/venues') page = <VenuesHome />;
  else if (route === '/chat/venues/admin') page = <VenueAdminPage />;
  else if (venueId) page = <VenuePage key={venueId} id={venueId} />;
  else if (chatTo) page = <NewChat to={decodeURIComponent(chatTo)} />;
  else if (sharePost) page = <SharePick postId={sharePost} />;
  else if (convId) page = <Conversation key={convId} id={convId} onSeen={refreshUnread} />;
  else if (route === '/account/recover') page = <Recover />;
  else if (resetTok) page = <ResetPassword token={resetTok} />;
  else if (joinTok) page = <Join token={joinTok} />;
  else if (uname) page = <UserPage key={uname} username={decodeURIComponent(uname)} />;
  else page = <Feed />;
  // Signed out, or the address is not verified yet: only the entry, sign-in, registration and code screens exist.
  // The address bar keeps the page that was asked for (for example a private invitation), so it opens after sign-in.
  if (goodbye) {
    return (
      <I18n.Provider value={{ t, locale }}>
        <Goodbye onDone={() => { navigate('/'); setGoodbye(false); reload(); }} />
      </I18n.Provider>
    );
  }
  if (!me) {
    const signedOutPage = route === '/account/recover' ? <Recover /> : resetTok ? <ResetPassword token={resetTok} /> : null;
    // a link that was opened before signing in (an invitation, a post, a listing, a member) opens after it; anything else lands on the feed
    const deep = !!joinTok || /^\/(p\/p_[a-z0-9]+|market\/l_[a-z0-9]+|u\/[^/]+)$/.test(route);
    const onAuth = (w: Who) => { setWho(w); if (w.state === 'verified' && !deep) navigate('/'); };
    return (
      <I18n.Provider value={{ t, locale }}>
        {!who
          ? <div className="auth"><main className="authbody">{offline ? <><p className="notice error" role="alert">{t.errors.network}</p><button className="btn" onClick={() => reload()}>{t.retry}</button></> : <p className="muted">{t.loading}</p>}</main></div>
          : signedOutPage && who.state === 'none'
            ? <div className="auth"><header className="authtop"><a className="backbtn" href="#/">{t.back}</a><span className="brand" aria-label={t.appName}><Wordmark /></span></header><main className="authbody">{signedOutPage}</main></div>
            : <AuthFlow who={who as Exclude<Who, { state: 'verified' }>} invited={!!joinTok} onChange={onAuth} />}
      </I18n.Provider>
    );
  }
  return (
    <I18n.Provider value={{ t, locale }}>
      <MeCtx.Provider value={{ me, reload }}>
      <div className={`shell has-tabs ${keyboard ? 'kbd' : ''}`}>
        {/* the avatar sits on the physical right and the wordmark on the physical left, in both languages */}
        <header className="topbar">
          <AvatarMenu />
          <span className="topmid">
            {!top && (
              <button className="backbtn" onClick={() => (history.length > 1 ? history.back() : navigate(home))}>
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 5l7 7-7 7" /></svg>
                {t.back}
              </button>
            )}
          </span>
          <HomeLink />
        </header>
        <main className="page">{page}</main>
        <Nav active={tab} unread={unread} />
      </div>
      </MeCtx.Provider>
    </I18n.Provider>
  );
}
