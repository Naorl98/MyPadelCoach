import { useEffect, useRef, useState } from 'react';
import { api, Post } from '../api';
import { clock, fill, useT } from '../i18n';
import { errText, useMe } from '../me';
import { useX } from '../strings';
import { AuthCard } from './Profile';
import { Avatar } from '../components/Avatar';

export function LikeButton({ post, onChange }: { post: Post; onChange: (p: Post) => void }) {
  const x = useX();
  const toggle = async () => {
    const want = !post.liked;
    onChange({ ...post, liked: want, likes: post.likes + (want ? 1 : -1) }); // optimistic; corrected by the answer
    try { const r = await api.like(post.id, want); onChange({ ...post, liked: r.liked, likes: r.likes }); } catch { onChange(post); }
  };
  return (
    <button className={`iconbtn ${post.liked ? 'on' : ''}`} aria-pressed={post.liked} aria-label={post.liked ? x.feed.unlike : x.feed.like} onClick={toggle}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill={post.liked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.600-7 10-7 10z" /></svg>
      <span>{post.likes}</span>
    </button>
  );
}

/** The clip itself. Nothing is downloaded until the person taps play. */
export function ClipPlayer({ post, videoRef }: { post: Post; videoRef?: React.RefObject<HTMLVideoElement | null> }) {
  const x = useX();
  const [on, setOn] = useState(false);
  const ratio = post.width && post.height ? `${post.width} / ${post.height}` : '16 / 9';
  if (!post.clipUrl) return <div className="clip" style={{ aspectRatio: ratio }} />;
  return (
    <div className="clip" style={{ aspectRatio: ratio }}>
      {on || videoRef
        ? <video ref={videoRef} src={post.clipUrl} poster={post.posterUrl ?? undefined} controls playsInline autoPlay={on} preload={videoRef ? 'metadata' : 'auto'} />
        : (
          <button className="clipposter" onClick={() => setOn(true)} aria-label={x.feed.play}>
            {post.posterUrl && <img src={post.posterUrl} alt="" loading="lazy" />}
            <span className="playbadge" aria-hidden><svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor"><path d="M8 5.5v13l11-6.500z" /></svg></span>
            {post.duration && <span className="dur" dir="ltr">{clock(post.duration)}</span>}
          </button>
        )}
    </div>
  );
}

export function PostCard({ post, onChange }: { post: Post; onChange: (p: Post) => void }) {
  const x = useX();
  return (
    <article className="post">
      <header className="row">
        <a className="row grow who" href={`#/u/${encodeURIComponent(post.author.username)}`}>
          <Avatar sm name={post.author.name} url={post.author.avatarUrl} />
          <span className="grow"><b dir="auto">{post.author.name}</b>{post.court && <small className="muted" dir="auto">{post.court.name}</small>}</span>
        </a>
        {post.mine && post.status !== 'published' && <span className={`pill st-${post.status === 'failed' ? 'failed' : post.status === 'draft' ? 'confirm' : 'processing'}`}>{x.feed.status[post.status]}</span>}
      </header>
      <ClipPlayer post={post} />
      {post.caption && <p className="caption" dir="auto">{post.caption}</p>}
      <footer className="row">
        {post.status === 'published' && <LikeButton post={post} onChange={onChange} />}
        <a className="iconbtn" href={`#/p/${post.id}`} aria-label={x.feed.open}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><path d="M4 5h16v11H9l-5 4z" /></svg>
          <span>{post.comments}</span>
        </a>
        {post.findings.length > 0 && <span className="pill ai">{x.post.aiFindings} {post.findings.length}</span>}
        <a className="link grow end" href={`#/p/${post.id}`}>{x.feed.open}</a>
      </footer>
    </article>
  );
}

export function Feed() {
  const t = useT();
  const x = useX();
  const { me } = useMe();
  const [tab, setTab] = useState<'all' | 'mine'>('all');
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const gen = useRef(0);
  const load = async (cursor: string | null, reset: boolean) => {
    const g = ++gen.current;
    setBusy(true);
    try {
      const r = tab === 'mine' ? { ...(await api.myPosts()), next: null } : await api.feed(cursor);
      if (g !== gen.current) return;
      setPosts((old) => (reset || !old ? r.posts : [...old, ...r.posts.filter((p) => !old.some((o) => o.id === p.id))]));
      setNext(r.next);
      setErr(null);
    } catch (e) { if (g === gen.current) setErr(errText(e, {}, t.errors)); } finally { if (g === gen.current) setBusy(false); }
  };
  const registered = !!me?.registered;
  useEffect(() => { if (registered) { setPosts(null); load(null, true); } }, [tab, registered]);
  if (!me) return <p className="muted">{t.loading}</p>;
  if (!registered) return <><h1>{x.feed.title}</h1><p className="notice">{x.feed.membersOnly}</p><AuthCard /></>;
  const patch = (p: Post) => setPosts((old) => old?.map((o) => (o.id === p.id ? p : o)) ?? null);
  return (
    <>
      <div className="row">
        <h1 className="grow">{x.feed.title}</h1>
        <a className="btn primary" href="#/post/new">{x.feed.newPost}</a>
      </div>
      <div className="segs fit" role="group">
        <button className={`seg ${tab === 'all' ? 'on' : ''}`} aria-pressed={tab === 'all'} onClick={() => setTab('all')}>{x.feed.all}</button>
        <button className={`seg ${tab === 'mine' ? 'on' : ''}`} aria-pressed={tab === 'mine'} onClick={() => setTab('mine')}>{x.feed.mine}</button>
      </div>
      {err && <p className="notice error" role="alert">{err} <button className="btn small" onClick={() => load(null, true)}>{t.retry}</button></p>}
      {!posts && !err && <p className="muted">{t.loading}</p>}
      {posts && posts.length === 0 && <p className="emptybox">{tab === 'mine' ? x.feed.emptyMine : x.feed.empty}</p>}
      <div className="feedlist">
        {posts?.map((p) => <PostCard key={p.id} post={p} onChange={patch} />)}
      </div>
      {next && <button className="btn" disabled={busy} onClick={() => load(next, false)}>{x.feed.more}</button>}
    </>
  );
}
void fill;
