// Outgoing mail through Resend. The API key is a Worker secret (RESEND_API_KEY); the sender (MAIL_FROM) must be
// on a domain verified in that Resend account. Addresses, codes and links are never written to logs.
import type { Env } from './env';
import { logSafe, now } from './lib';

export const mailConfigured = (env: Env) => env.ENVIRONMENT === 'local' || !!(env.RESEND_API_KEY && env.MAIL_FROM);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** One branded Hebrew message: a heading, paragraphs, and optionally a large code or a button. */
function layout(o: { heading: string; lines: string[]; code?: string; button?: { label: string; url: string }; footer: string }): string {
  const p = (t: string) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.6;color:#0f1b2d">${esc(t)}</p>`;
  return `<!doctype html><html lang="he" dir="rtl"><body style="margin:0;background:#f3f6fb;font-family:Arial,'Arial Hebrew',Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f6fb;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:14px;overflow:hidden;text-align:right" dir="rtl">
<tr><td style="background:#0A1F16;padding:18px 24px;color:#F1F6EC;font-size:18px;font-weight:bold"><span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:#B8F53B;vertical-align:middle"></span>&nbsp; VolleyAlley</td></tr>
<tr><td style="padding:24px">
<h1 style="margin:0 0 14px;font-size:22px;color:#0b2545">${esc(o.heading)}</h1>
${o.lines.map(p).join('')}
${o.code ? `<p dir="ltr" style="margin:6px 0 20px;text-align:center;font-size:34px;font-weight:bold;letter-spacing:8px;color:#0b2545;background:#e6efff;border-radius:12px;padding:14px 0">${esc(o.code)}</p>` : ''}
${o.button ? `<p style="margin:6px 0 20px;text-align:center"><a href="${esc(o.button.url)}" style="display:inline-block;background:#1f6feb;color:#ffffff;text-decoration:none;font-weight:bold;font-size:16px;padding:13px 26px;border-radius:12px">${esc(o.button.label)}</a></p>` : ''}
<p style="margin:0;font-size:13px;line-height:1.6;color:#5b6b82">${esc(o.footer)}</p>
</td></tr></table></td></tr></table></body></html>`;
}

export interface Mail { subject: string; text: string; html: string }

export const codeMail = (code: string, minutes: number): Mail => ({
  subject: `${code} הוא קוד האימות שלך ב-VolleyAlley`,
  text: `קוד האימות שלך ב-VolleyAlley: ${code}\n\nהקוד בתוקף ל-${minutes} דקות ומתאים לשימוש אחד.\nאם לא ביקשתם קוד, אפשר להתעלם מההודעה. אל תעבירו את הקוד לאף אחד.`,
  html: layout({ heading: 'קוד האימות שלך', lines: ['הזינו את הקוד במסך האימות של VolleyAlley כדי להשלים את הכניסה:'], code, footer: `הקוד בתוקף ל-${minutes} דקות ומתאים לשימוש אחד. אם לא ביקשתם קוד, אפשר להתעלם מההודעה. אל תעבירו את הקוד לאף אחד.` }),
});

export const alreadyRegisteredMail = (base: string): Mail => ({
  subject: 'ניסיון הרשמה ל-VolleyAlley עם הכתובת שלך',
  text: `מישהו ניסה להירשם ל-VolleyAlley עם הכתובת הזאת, אבל כבר יש לה חשבון.\n\nאם זה הייתם אתם, אפשר להתחבר: ${base}/\nשכחתם סיסמה? ${base}/#/account/recover\n\nאם זה לא הייתם אתם, אין צורך לעשות דבר.`,
  html: layout({ heading: 'כבר יש לך חשבון', lines: ['מישהו ניסה להירשם ל-VolleyAlley עם הכתובת הזאת, אבל כבר יש לה חשבון.', 'אם זה הייתם אתם, התחברו עם הסיסמה שלכם. אם שכחתם אותה, אפשר לאפס אותה ממסך ההתחברות.'], button: { label: 'כניסה ל-VolleyAlley', url: `${base}/` }, footer: 'אם זה לא הייתם אתם, אין צורך לעשות דבר. החשבון שלכם לא השתנה.' }),
});

export const resetMail = (url: string): Mail => ({
  subject: 'איפוס הסיסמה ב-VolleyAlley',
  text: `קישור לאיפוס הסיסמה (בתוקף לשעה, לשימוש אחד):\n${url}\n\nאם לא ביקשתם איפוס, אפשר להתעלם מההודעה.`,
  html: layout({ heading: 'איפוס סיסמה', lines: ['ביקשתם לאפס את הסיסמה לחשבון VolleyAlley.'], button: { label: 'בחירת סיסמה חדשה', url }, footer: 'הקישור בתוקף לשעה ומתאים לשימוש אחד. אם לא ביקשתם איפוס, אפשר להתעלם מההודעה.' }),
});

/** Sends one message. Local: written to the outbox table instead of being sent. False when it could not be sent. */
export async function sendMail(env: Env, to: string, mail: Mail): Promise<boolean> {
  if (env.ENVIRONMENT === 'local') {
    await env.DB.prepare('INSERT INTO outbox (recipient, subject, body, created_at) VALUES (?, ?, ?, ?)').bind(to, mail.subject, mail.text, now()).run();
    return true;
  }
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) return false;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject: mail.subject, text: mail.text, html: mail.html }),
    });
    if (!r.ok) logSafe('mail.failed', { status: r.status });
    return r.ok;
  } catch {
    logSafe('mail.failed', { status: 0 });
    return false;
  }
}
