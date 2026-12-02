import { FormEvent, useEffect, useRef, useState } from 'react';
import { api, ApiError, Comment, Post } from '../api';
import { clock, fill, useT } from '../i18n';
import { errText, useMe } from '../me';
import { useX } from '../strings';
import { ClipPlayer, LikeButton } from './Feed';
import { AuthCard } from './Profile';
import { Avatar } from '../components/Avatar';

function ReportBox({ type, id, onDone }: { type: 'post' | 'comment'; id: string; onDone: () => void }) {
  const x = useX();
  const [sent, setSent] = useState(false);
  const send = async (reason: string) => { await api.flag(type, id, reason).catch(() => undefined); setSent(true); };
  if (sent) return <p className="notice" role="status">{x.post.reported} <button className="btn small" onClick={onDone}>{'OK'}</button></p>;
  return (
    <div className="card stack tight" role="group" aria-label={x.post.reportTitle}>
      <b>{x.post.reportTitle}</b>
      {Object.entries(x.post.reasons).map(([k, label]) => <button key={k} className="btn small start" onClick={() => send(k)}>{label}</button>)}
      <button className="link start" onClick={onDone}>{x.post.cancelReply}</button>
    </div>
  );
}

function Comments({ post, video, onCount }: { post: Post; video: React.RefObject<HTMLVideoElement | null>; onCount: (n: number) => void }) {
  const t = useT();
  const x = useX();
  const [list, setList] = useState<Comment[]>([]);
  const [body, setBody] = useState('');
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [atOn, setAtOn] = useState(false);
  const [at, setAt] = useState(0);
  const [reporting, setReporting] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const all: Comment[] = [];
    let after = 0;
    for (let i = 0; i < 10; i++) {
      const r = await api.comments(post.id, after);
      all.push(...r.comments);
      if (!r.next) break;
      after = r.next;
    }
    setList(all);
    onCount(all.filter((c) => !c.deleted).length);
  };
  useEffect(() => { load().catch(() => undefined); }, [post.id]);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      await api.addComment(post.id, { body, parentId: replyTo?.id ?? null, kind: !replyTo && atOn ? 'feedback' : 'comment', atS: !replyTo && atOn ? at : null });
      setBody(''); setReplyTo(null); setAtOn(false);
      await load();
    } catch (e2) { setErr(errText(e2, {}, t.errors)); } finally { setBusy(false); }
  };
  const seek = (s: number) => { const v = video.current; if (v) { v.currentTime = s; v.play().catch(() => undefined); v.scrollIntoView({ block: 'center', behavior: 'smooth' }); } };
  const top = list.filter((c) => !c.parentId);
  const item = (c: Comment, child: boolean) => (
    <li key={c.id} className={child ? 'reply' : ''}>
      <div className="row">
        <Avatar sm name={c.author.name} url={c.author.avatarUrl} />
        <a className="grow who" href={`#/u/${encodeURIComponent(c.author.username)}`}><b dir="auto">{c.author.name}</b></a>
        {c.kind === 'feedback' && c.atS !== null && !c.deleted && (
          <button className="ts" dir="ltr" onClick={() => seek(c.atS!)} aria-label={fill(x.post.seek, { t: clock(c.atS) })}>{clock(c.atS)}</button>
        )}
      </div>
      {c.deleted ? <p className="muted small">{x.post.deleted}</p> : <p dir="auto" className="cbody">{c.body}</p>}
      {!c.deleted && (
        <div className="row cactions">
          {!child && <button className="link" onClick={() => { setReplyTo(c); document.getElementById('cbox')?.focus(); }}>{x.post.reply}</button>}
          {(c.mine || post.mine) && <button className="link" onClick={async () => { await api.deleteComment(c.id).catch(() => undefined); await load(); }}>{x.post.deleteComment}</button>}
          {!c.mine && <button className="link" onClick={() => setReporting(c.id)}>{x.post.report}</button>}
        </div>
      )}
      {reporting === c.id && <ReportBox type="comment" id={c.id} onDone={() => setReporting(null)} />}
      {!child && <ul className="clist">{list.filter((r) => r.parentId === c.id).map((r) => item(r, true))}</ul>}
    </li>
  );
  return (
    <section className="stack tight" aria-labelledby="comm">
      <h2 id="comm">{x.post.community}</h2>
      <p className="muted small">{x.post.communityNote}</p>
      {top.length === 0 && <p className="muted">{x.post.noComments}</p>}
      <ul className="clist">{top.map((c) => item(c, false))}</ul>
      <form className="composer stack tight" onSubmit={send}>
        {replyTo && <p className="small">{fill(x.post.replyTo, { name: replyTo.author.name })} <button type="button" className="link" onClick={() => setReplyTo(null)}>{x.post.cancelReply}</button></p>}
        {!replyTo && (
          <label className="check small">
            <input type="checkbox" checked={atOn} onChange={(e) => { setAt(Math.round((video.current?.currentTime ?? 0) * 10) / 10); setAtOn(e.target.checked); }} />
            <span>{fill(x.post.feedbackToggle, { t: clock(atOn ? at : video.current?.currentTime ?? 0) })}</span>
          </label>
        )}
        <div className="row nowrap">
          <textarea id="cbox" className="grow" dir="auto" rows={1} maxLength={500} placeholder={x.post.addComment} aria-label={x.post.addComment} value={body} onChange={(e) => setBody(e.target.value)} />
          <button className="btn primary" disabled={busy || !body.trim()}>{x.post.send}</button>
        </div>
        {err && <p className="notice error" role="alert">{err}</p>}
      </form>
    </section>
  );
}

export function PostPage({ id }: { id: string }) {
  const t = useT();
  const x = useX();
  const { me } = useMe();
  const [post, setPost] = useState<Post | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [waited, setWaited] = useState(0);
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState('');
  const [reporting, setReporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const registered = !!me?.registered;
  const load = () => api.post(id).then((r) => { setPost(r.post); setErr(null); return r.post; }).catch((e) => { setErr(e instanceof ApiError && e.status === 404 ? x.post.notFound : errText(e, {}, t.errors)); return null; });
  useEffect(() => {
    if (!registered) return;
    let alive = true, timer = 0, n = 0;
    const tick = async () => {
      const p = await load();
      if (!alive) return;
      // poll only while the clip is being cut
      if (p && (p.status === 'processing' || p.status === 'uploading')) { n += 1; setWaited(n); timer = window.setTimeout(tick, Math.min(15000, 3000 + n * 1000)); }
    };
    tick();
    return () => { alive = false; clearTimeout(timer); };
  }, [id, registered]);

  if (!me) return <p className="muted">{t.loading}</p>;
  if (!registered) return <><p className="notice">{x.feed.membersOnly}</p><AuthCard /></>;
  if (err) return <p className="notice error" role="alert">{err}</p>;
  if (!post) return <p className="muted">{t.loading}</p>;

  const act = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); await load(); } catch (e) { setErr(errText(e, {}, t.errors)); } finally { setBusy(false); } };
  const link = `${location.origin}/#/p/${post.id}`;
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); } catch { /* shown below to copy by hand */ } };
  const del = async () => { if (!confirm(x.post.deleteConfirm)) return; await api.deletePost(post.id).catch(() => undefined); location.hash = '/feed'; };

  const header = (
    <header className="row">
      <a className="row grow who" href={`#/u/${encodeURIComponent(post.author.username)}`}>
        <Avatar sm name={post.author.name} url={post.author.avatarUrl} />
        <span className="grow"><b dir="auto">{post.author.name}</b>{post.court && <small className="muted" dir="auto">{post.court.name}</small>}</span>
      </a>
      {post.mine && <span className={`pill st-${post.status === 'published' ? 'complete' : post.status === 'failed' ? 'failed' : post.status === 'processing' ? 'processing' : 'confirm'}`}>{x.feed.status[post.status]}</span>}
    </header>
  );
  const findings = post.findings.length > 0 && (
    <section className="card stack tight ai" aria-labelledby="aif">
      <h2 id="aif"><span className="pill ai">{x.aiCoach}</span> {x.post.aiFindings}</h2>
      <p className="muted small">{x.post.aiNote}</p>
      <ul className="clist">
        {post.findings.map((f, i) => (
          <li key={i}>
            <div className="row"><b className="grow" dir="auto">{f.title}</b>
              <button className="ts" dir="ltr" aria-label={fill(x.post.seek, { t: clock(f.start) })} onClick={() => { if (video.current) { video.current.currentTime = f.start; video.current.play().catch(() => undefined); } }}>{clock(f.start)}</button>
            </div>
            <p dir="auto" className="small">{f.interpretation}</p>
            <p dir="auto" className="action small">{f.action}</p>
          </li>
        ))}
      </ul>
    </section>
  );

  // ---- the author's own unpublished post: status, preview, confirmation ---------------------------
  if (post.mine && post.status !== 'published') {
    return (
      <div className="stack">
        <h1>{x.post.previewTitle}</h1>
        {header}
        {(post.status === 'processing' || post.status === 'uploading') && <p className="notice" role="status">{waited > 12 ? x.post.processingSlow : x.post.processing}</p>}
        {post.status === 'failed' && (
          <div className="notice error" role="alert">
            <p>{post.statusDetail === 'source_gone' ? x.post.failedGone : x.post.failed}</p>
            {post.statusDetail !== 'source_gone' && <button className="btn small" disabled={busy} onClick={() => act(() => api.retryPost(post.id))}>{x.post.retry}</button>}
          </div>
        )}
        {post.clipUrl && (
          <>
            <p className="muted">{post.status === 'unpublished' ? x.post.unpublishedNote : fill(x.post.previewBody, { n: (post.duration ?? 0).toFixed(1) })}</p>
            <ClipPlayer post={post} videoRef={video} />
            {post.caption && <p className="caption" dir="auto">{post.caption}</p>}
            {findings}
            <label className="check"><input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} /><span>{x.post.rights}</span></label>
            <button className="btn primary big" disabled={!rights || busy} onClick={() => act(() => api.publishPost(post.id))}>{post.status === 'unpublished' ? x.post.republish : x.post.publish}</button>
          </>
        )}
        <button className="btn danger" onClick={del}>{x.post.delete}</button>
      </div>
    );
  }

  return (
    <div className="stack">
      {header}
      <ClipPlayer post={post} videoRef={video} />
      {editing ? (
        <form className="stack tight" onSubmit={(e) => { e.preventDefault(); act(async () => { await api.patchPost(post.id, { caption }); setEditing(false); }); }}>
          <textarea dir="auto" maxLength={500} rows={3} aria-label={x.post.editCaption} value={caption} onChange={(e) => setCaption(e.target.value)} />
          <div className="row"><button className="btn primary small">{x.post.saveCaption}</button><button type="button" className="btn small" onClick={() => setEditing(false)}>{t.cancel}</button></div>
        </form>
      ) : post.caption && <p className="caption" dir="auto">{post.caption}</p>}
      <div className="row">
        <LikeButton post={post} onChange={setPost} />
        <button className="btn small" onClick={copy}>{copied ? x.post.linkCopied : x.post.copyLink}</button>
        {'share' in navigator && <button className="btn small" onClick={() => navigator.share({ url: link }).catch(() => undefined)}>{x.post.share}</button>}
        {post.status === 'published' && <a className="btn small" href={`#/chat/share/${post.id}`}>{x.post.toChat}</a>}
        {!post.mine && <button className="link" onClick={() => setReporting(true)}>{x.post.report}</button>}
      </div>
      {copied && <p className="muted small">{x.post.linkNote}</p>}
      {reporting && <ReportBox type="post" id={post.id} onDone={() => setReporting(false)} />}
      {findings}
      <Comments post={post} video={video} onCount={(n) => setPost((p) => (p ? { ...p, comments: n } : p))} />
      {post.mine && (
        <details className="card">
          <summary>{x.feed.mine}</summary>
          <div className="stack tight" style={{ paddingBlockStart: 8 }}>
            <button className="btn small start" onClick={() => { setCaption(post.caption); setEditing(true); window.scrollTo({ top: 0 }); }}>{x.post.editCaption}</button>
            <button className="btn small start" disabled={busy} onClick={() => { if (confirm(x.post.unpublishConfirm)) act(() => api.unpublishPost(post.id)); }}>{x.post.unpublish}</button>
            <button className="btn small start danger" onClick={del}>{x.post.delete}</button>
          </div>
        </details>
      )}
    </div>
  );
}
