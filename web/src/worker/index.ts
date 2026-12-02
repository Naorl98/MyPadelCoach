import { routeApi, routeInternal, routeMedia } from './api';
import type { Env, JobMessage } from './env';
import { buildVideoReport, dispatchIngest, runPointAnalysis, sweepStaleJobs } from './jobs';
import { errorResponse, logSafe } from './lib';
import { dispatchClip, routePostMedia, sweepPosts } from './feed';
import { sweepPendingRegistrations } from './authflow';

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
      else if (url.pathname.startsWith('/internal/')) res = await routeInternal(req, env, url);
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
    await sweepPendingRegistrations(env).catch((e) => logSafe('sweep.pending_failed', { error: String(e).slice(0, 120) }));
  },
} satisfies ExportedHandler<Env, JobMessage>;
