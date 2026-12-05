import { routeApi, routeInternal, routeMedia } from './api';
import type { Env, JobMessage } from './env';
import { buildVideoReport, dispatchIngest, runPointAnalysis, sweepStaleJobs } from './jobs';
import { errorResponse, logSafe } from './lib';
import { dispatchClip, routePostMedia, sweepPosts } from './feed';
import { sweepPendingRegistrations } from './authflow';
import { dispatchReel, routeReelMedia, sweepReels } from './reels';
import { runVenueSync } from './venuesync';

/**
 * The address people paste into other apps: /p/<post> or /u/<username>. A link preview is fetched by a
 * crawler that is not a member, and every post and profile is for signed-in members only, so the page
 * is the same generic VolleyAlley card for all of them. It never reads the database: no caption, author,
 * poster or profile detail can leak through it, and it does not reveal whether the post exists.
 */
function sharePreview(env: Env, url: URL): Response {
  const m = /^\/(p\/p_[a-z0-9]{6,40}|u\/[A-Za-z0-9_.-]{3,24})\/?$/.exec(url.pathname);
  const dest = m ? `/#/${m[1]}` : '/';
  const base = env.PUBLIC_BASE_URL.replace(/\/+$/, '');
  const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VolleyAlley</title><meta name="robots" content="noindex">
<meta property="og:site_name" content="VolleyAlley"><meta property="og:type" content="website"><meta property="og:title" content="VolleyAlley">
<meta property="og:description" content="מעלים נקודה. מקבלים עוד זווית. נכנסים לחשבון כדי לצפות."><meta property="og:image" content="${base}/og.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">
<meta http-equiv="refresh" content="0;url=${dest}"></head><body><a href="${dest}">VolleyAlley</a><script>location.replace(${JSON.stringify(dest)})</script></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });
}

const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'DENY',
};

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    void ctx;
    const url = new URL(req.url);
    let res: Response;
    try {
      if (url.pathname.startsWith('/api/')) res = await routeApi(req, env, url);
      else if (url.pathname.startsWith('/media/')) res = await routeMedia(req, env, url);
      else if (url.pathname.startsWith('/pm/')) res = await routePostMedia(req, env, url);
      else if (url.pathname.startsWith('/rm/')) res = await routeReelMedia(req, env, url);
      else if (url.pathname.startsWith('/internal/')) res = await routeInternal(req, env, url);
      else if (url.pathname.startsWith('/p/') || url.pathname.startsWith('/u/')) res = sharePreview(env, url);
      else res = await env.ASSETS.fetch(req);
    } catch (e) {
      res = errorResponse(e);
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
    return out;
  },

  async queue(batch: MessageBatch<JobMessage>, env: Env): Promise<void> {
    for (const msg of batch.messages) {
      const body = msg.body;
      try {
        if (body.type === 'ingest') {
          const r = await dispatchIngest(env, body.jobId);
          if (r === 'retry') msg.retry({ delaySeconds: Math.min(300, 15 * 2 ** Math.min(msg.attempts, 4)) });
          else msg.ack();
        } else if (body.type === 'analyze') {
          await runPointAnalysis(env, body, msg.attempts >= 3);
          msg.ack();
        } else if (body.type === 'clip') {
          const r = await dispatchClip(env, body.postId);
          if (r === 'retry') msg.retry({ delaySeconds: Math.min(300, 15 * 2 ** Math.min(msg.attempts, 4)) });
          else msg.ack();
        } else if (body.type === 'reel') {
          const r = await dispatchReel(env, body.reelId);
          if (r === 'retry') msg.retry({ delaySeconds: Math.min(300, 15 * 2 ** Math.min(msg.attempts, 4)) });
          else msg.ack();
        } else if (body.type === 'report') {
          await buildVideoReport(env, body.videoId, body.rev);
          msg.ack();
        } else {
          msg.ack();
        }
      } catch (e) {
        logSafe('queue.error', { type: body.type, attempts: msg.attempts, error: e instanceof Error ? e.message : String(e) });
        msg.retry({ delaySeconds: 10 * msg.attempts });
      }
    }
  },

  async scheduled(_c: ScheduledController, env: Env): Promise<void> {
    await sweepStaleJobs(env);
    await sweepPosts(env);
    await sweepReels(env).catch((e) => logSafe('sweep.reels_failed', { error: String(e).slice(0, 120) }));
    await runVenueSync(env, 'cron').catch((e) => logSafe('venuesync.failed', { error: String(e).slice(0, 120) }));
    await sweepPendingRegistrations(env).catch((e) => logSafe('sweep.pending_failed', { error: String(e).slice(0, 120) }));
  },
} satisfies ExportedHandler<Env, JobMessage>;
