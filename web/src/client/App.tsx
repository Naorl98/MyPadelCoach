import { useEffect, useMemo, useState } from 'react';
import { applyLocale, detectLocale, DICTS, I18n } from './i18n';
import { Home } from './pages/Home';
import { NewAnalysis } from './pages/NewAnalysis';
import { VideoPage } from './pages/VideoPage';

export function navigate(hash: string) { location.hash = hash; }

function useRoute() {
  const [h, setH] = useState(location.hash);
  useEffect(() => {
    const f = () => { setH(location.hash); window.scrollTo(0, 0); };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return h.replace(/^#/, '') || '/';
}

export function App() {
  const locale = useMemo(detectLocale, []);
  useEffect(() => applyLocale(locale), [locale]);
  const route = useRoute();
  const t = DICTS[locale];
  const vm = /^\/v\/(v_[a-z0-9]+)$/.exec(route);
  return (
    <I18n.Provider value={{ t, locale }}>
      <header className="topbar">
        <a className="brand" href="#/"><span className="ball" aria-hidden />{t.appName}</a>
        {route !== '/' && <a className="link" href="#/">{t.history}</a>}
      </header>
      <main className="page">
        {vm ? <VideoPage key={vm[1]} id={vm[1]} /> : route === '/new' ? <NewAnalysis /> : <Home />}
      </main>
    </I18n.Provider>
  );
}
