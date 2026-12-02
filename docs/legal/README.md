# Legal drafts: status and open questions

Four drafts, in Hebrew, written from what the code does on branch `feat/rallyalley-social`:

| File | Document |
| --- | --- |
| `terms.md` | Terms of Use |
| `privacy.md` | Privacy Policy |
| `community.md` | Community Guidelines |
| `accessibility.md` | Accessibility Statement |

**None of them has been reviewed by a lawyer. They are not published as binding documents.** The app
shows each one under a banner that says it is a draft. The build copies these four files (not this
one) to `/legal/*.md` so the settings screen can show them.

The service is called RallyAlley in the drafts. Until the redesign is approved the live site still
says MyPadelCoach.

## What the owner has to decide or supply

1. **Who operates the service.** The drafts say `[שם המפעיל]`, `[כתובת]`, `[אימייל ליצירת קשר]`. A
   privacy policy and an accessibility statement need a named operator and a working contact.
2. **Account deletion policy** (the feature is built and switched off in production):
   * removed at once: profile, picture, posts and their clips, private analyses with every derived
     file, doubles shares, likes, follows, blocks, sessions, level answers, favourite courts;
   * kept: messages the person sent in other members' conversations, shown under "משתמש שנמחק";
     comments are emptied but keep their place in a thread; reports (`flags`) the person filed or that
     were filed about their content keep the internal user id;
   * nothing is kept for a grace period: deletion cannot be undone.
   Questions: is keeping messages acceptable; should there be a waiting period before the purge;
   how long may report records be kept. To enable: add `"ACCOUNT_DELETION": "on"` to the production
   `vars` in `web/wrangler.jsonc`.
3. **Minimum age.** Registration accepts ages 8 to 99 and the app has a social feed and private
   messages. The Terms draft says 16, with a parent's consent under 18. The code does not enforce 16.
   Decide the age and whether registration should enforce it.
4. **Retention.** There is no automatic expiry: videos, posts and messages stay until the member
   deletes them. Sign-in sessions last 60 days from last use. Mail outbox rows and sign-in attempt
   counters are not purged on a schedule. The policy says so; decide whether to add limits.
5. **Gemini wording step.** When a Gemini key is configured the Worker sends the text of findings
   (never footage, frames, audio, names or ids) to Google to improve wording. Google's handling of
   that text depends on the account tier behind the key. Confirm the tier before the policy is
   published, or turn the step off (`LLM_POLISH=off`).
6. **Where processing happens.** The media service (video decoding and player tracking) currently runs
   on the operator's own computer behind a Cloudflare tunnel. The policy says processing happens on
   "servers operated by us"; rewrite it when the service moves.
7. **Moderation.** Reports are stored for review; there is no moderation screen, no response-time
   commitment and no appeal path. The guidelines promise only what exists.
8. **Accessibility.** No audit by an accessibility professional was done, and nothing was tested on a
   real phone with VoiceOver. The statement lists known gaps and needs a named accessibility contact.
9. **Notifications.** The app sends no push or e-mail notifications apart from account mail
   (verification code, password reset, address-in-use notice).
