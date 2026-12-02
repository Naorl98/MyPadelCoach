# Accounts, profiles, sharing and community

How the account and community features work, what they store, and what is not there yet.
Everything runs on the existing Worker, D1 database and R2 bucket (Workers Free).

## Accounts and sessions

Every app screen and every app API needs a signed-in session whose e-mail address is verified.
Without one the API answers `401 sign_in_required`; with a session that is not verified yet it
answers `403 email_unverified`. Only the sign-in flow itself (`/api/me`, `/api/auth/*`) is open.

- **Entry**: a signed-out visitor sees "התחברות" and "הרשמה". No session or user row is created by
  looking at it.
- **Registration** needs e-mail, password (8+ characters), full name, age (8-99), gender
  (זכר / נקבה) and dominant hand (שמאל / ימין). It creates an unverified account and mails a code.
  - The full name is the community display name. The e-mail address is never shown to anyone. Age,
    gender and dominant hand are hidden from other members until the owner shows them in the profile
    (`visibility_json`, the same per-field controls as before).
  - A community handle (`username`) is generated from the Latin letters of the name, or
    `player` + digits; it is never derived from the address.
- **Verification code**: 6 digits from a cryptographic random source, valid 10 minutes, single use.
  - Stored only as an HMAC (keyed with `URL_SIGNING_SECRET`, bound to the account and the address) in
    `email_codes`, one row per account. Issuing a new code replaces the row, so the previous code
    stops working. Verifying deletes the row in the same batch that marks the address verified.
  - 5 attempts per code, counted atomically before the comparison (parallel guesses cannot exceed
    it); after that even the right code is refused until a new one is issued.
  - "שליחה מחדש": once a minute, 5 codes an hour per account, 8 an hour per mailbox across accounts.
  - "שינוי כתובת אימייל" on the code screen replaces the address and the code without the one-minute
    wait (the hourly limits still count it).
  - Registrations are limited to 10 an hour per network address.
- **One account per address, without telling strangers which addresses exist**: registering with an
  address that already has a verified account answers exactly like any other registration. The
  owner of the address gets a notice mail instead of a code, and the new row can never be verified.
  If two unfinished registrations use one address, the first to enter its code owns it.
- **Sign-in**: e-mail and password. A verified account opens "המאמן שלי", or the private
  invitation link that was opened before signing in. An unverified one is held at the code screen
  (a new code is sent if none is open). Throttled per address (8 failures in 15 minutes) and per
  network address.
- **Passwords**: PBKDF2-SHA256 through Web Crypto, 100,000 iterations (the most the Workers runtime
  allows), 16-byte random salt, stored as `pbkdf2-sha256$iterations$salt$hash`.
- **Sessions** are rows in `sessions` (hash of a random token in an `HttpOnly; Secure; SameSite=Lax`
  cookie, 60 days, extended while in use). Each device has its own. They are revoked server-side on
  sign-out, on password change (other devices) and on password reset (all).
- **Changing the address later** (profile → account): the password is asked again, a code goes to
  the new address, and the old address stays the sign-in name until the new one is verified.
- **Password reset**: a single-use link (1 hour) to the verified address. Requests answer the same
  whether or not the address exists.
- **Unfinished registrations** that own nothing are deleted after 48 hours by the cron sweep.

### Accounts from before e-mail sign-in

Migration `0006_email_auth.sql` only adds a table, a column and indexes; no row is changed or removed.

- **Username-only account**: on the sign-in screen, "יש לי חשבון ותיק עם שם משתמש" accepts the
  username and password. That proves ownership and opens exactly one screen: add an e-mail address
  and enter its code. The account, its reports and its videos are untouched and become reachable
  again once the address is verified. From then on the account signs in with the address.
- **Device-only analyses** (uploaded before any account existed): the old device cookie no longer
  opens anything by itself. The entry screen says how many analyses the device holds; registering
  from that device turns the same user row into the account, and signing in to an existing account
  from it offers to move them (only the rows that device owns).

### Mail

Mail is sent with Resend from `MAIL_FROM` (set in `wrangler.jsonc`; a sender on a domain verified in
the Resend account). `RESEND_API_KEY` is a Worker secret: a sending-only key scoped to that domain,
separate from any other project's key and sender.

    npx wrangler secret put RESEND_API_KEY --env production

The mails are Hebrew, right-to-left, MyPadelCoach-branded, with a plain-text part. Logs record only
the HTTP status of a failed send: never the address, the code or the key. If mail cannot be sent,
registration answers `mail_unavailable` and a code that was not delivered is not redeemable.
Locally and in tests, mail is written to the `outbox` table instead of being sent.

## Profile

Fields: display name, city, optional age and gender, dominant hand, playing style, level, favourite
courts, number of uploaded videos (computed: the user's own uploads, not analyses shared with them).

The community profile (`GET /api/users/:username`, members only) returns only the fields the owner
chose to show. Defaults: city, hand, style, level and courts shown; **age, gender and video count
hidden**. E-mail, account details, analyses and reports are never part of it.

## Court directory

One table, `courts`, serves favourite courts, feed tags and game cards.

- It is a **small list maintained by hand**. It was seeded with the two venue names visible in the
  owner's sample footage. The real list of venues and cities should come from the owner.
- Members can suggest a missing court. A suggestion has status `suggested` and is visible only to the
  member who made it until it is approved:

```sh
npx wrangler d1 execute my-padel-coach --remote --env production \
  --command "SELECT id, name, city FROM courts WHERE status = 'suggested'"
npx wrangler d1 execute my-padel-coach --remote --env production \
  --command "UPDATE courts SET status = 'active', city = 'CITY' WHERE id = 'c_...'"
```

## Private doubles sharing

The owner of an analysed video creates an invite (link + QR code) for one partner.

- The link holds a random token; only its hash is stored. It is valid for 14 days and for **one**
  person: accepting is a single atomic update, so two people opening the same link cannot both join.
- Accepting creates the partner's **own** video row (`media_id` points at the original). It reuses
  the processed media, so nothing is uploaded or processed again. Confirmed play boundaries are
  copied; the player selection is not. The partner marks themselves and gets a personal report;
  findings about the pair appear in both reports.
- Neither player can change the other's analysis. A shared analysis cannot be shared onward.
- The owner can revoke: the partner's copy and report are deleted, the original is untouched.
  Deleting the original removes all copies. The partner deleting their copy leaves the original intact.
- Playback uses the same signed, expiring URLs as before. A URL that was already issued stays valid
  until it expires (at most one hour) after access is revoked; no new URLs are issued.

## Chat transport: what was checked before choosing

Verified against the Cloudflare documentation on 2 December 2026: Workers Free allows 100,000
requests per day and 10 ms CPU per request. Durable Objects with SQLite storage are available on the
Free plan and a WebSocket upgrade counts as one request.

Chat starts with **plain polling over D1** with cursor pagination: messages are fetched only while a
conversation is open and the tab is visible; the unread count is fetched on app open, on focus and at
a slow interval. This needs no new infrastructure. WebSockets through a Durable Object are the
upgrade path if polling volume approaches the daily request limit; that is a code and configuration
change, not a paid service.

## Community feed

Members (registered accounts) can post short clips, like, comment, reply, leave feedback tied to a
moment in the clip, and report posts or comments. The feed and post links are not visible without
signing in.

### What a post contains, and nothing more

- A post has **its own video object** in R2 (`posts/<id>/clip.mp4`) plus a poster frame. The media
  service cuts it with ffmpeg from the chosen range: re-encoded (so it cannot start before the chosen
  start, as a stream copy would), at most 60 seconds, at most 1280 px on the long side, with container
  metadata removed (device, location, creation time).
- A post never points at the private analysis media. Deleting or unpublishing a post cannot touch
  the analysis, and the post's playback route cannot reach analysis files.
- From an analysis, the author ticks which findings to attach. Only findings whose evidence lies
  inside the chosen range can be attached; a snapshot of those is stored with times relative to the
  clip. The post does not reveal which analysis it came from.
- Only the person who uploaded the footage can post from an analysis; a partner who received it
  through doubles sharing cannot.
- For a direct upload the whole file is uploaded privately as the source for trimming; it is deleted
  when the post is published (and with the post if it never is). Direct uploads are limited to 300 MB.

### Publishing and unpublishing

- Cutting produces a **draft** that only the author can open. The author sees the actual clip that
  would be published, must tick "I have permission to share this footage", and then publishes.
- Playback URLs are signed and expire after an hour, and **every playback request also checks that
  the post is published at that moment**. Unpublishing therefore cuts access immediately, including
  for URLs issued earlier. The author keeps a separate author-only preview path.
- Unpublished posts stay with the author, who can publish again or delete. Deleting removes the clip
  and poster from R2, with likes and comments.
- Deleting the analysis a clip was cut from does not remove a published clip (it is the author's own
  separate copy); the author removes it by deleting the post.

### Labels and moderation

- Findings attached from an analysis are shown under "ממצאי AI" with a note that they were generated
  automatically. Comments and timestamped feedback are shown under "משוב מהקהילה" with a note that
  they are personal opinions.
- A member who reports a post no longer sees it in their feed. Reports are stored in `flags` and
  reviewed by hand; there is no automatic removal:

```sh
npx wrangler d1 execute my-padel-coach --remote --env production \
  --command "SELECT target_type, target_id, reason, note, COUNT(*) n FROM flags WHERE status = 'open' GROUP BY 1, 2, 3, 4"
# take a post down without deleting the author's data:
npx wrangler d1 execute my-padel-coach --remote --env production \
  --command "UPDATE posts SET status = 'unpublished' WHERE id = 'p_...'"
```

### Dependency on the media service

Clips are cut by the same media service that analyses videos, which in the beta runs on a laptop.
While it is off, a new post stays in "the clip is being cut" and is picked up automatically when the
service returns (queue retries, then the 5-minute sweeper, up to four attempts before it is marked
failed with a retry button). Watching, liking and commenting do not depend on it.

## Chat and game coordination

Members can hold direct and group text conversations, share feed posts in them, and plan a game.

### Who can read and write

Every chat and game endpoint first loads the caller's own membership row for that conversation; a
conversation the caller is not an active part of answers 404, the same as one that does not exist.

| State | Meaning | Can read | Can write |
| --- | --- | --- | --- |
| `active` | member | yes | yes |
| `requested` | first contact in a direct conversation, not answered | yes (to decide) | no |
| `invited` | group invitation, not answered | no (sees the group name, the inviter and the member count) | no |
| `declined`, `left`, `removed` | no access | no | no |

- **Message requests**: the first message to someone is a request. The sender may leave at most three
  messages until it is accepted. The recipient can accept, decline or block. After a decline the
  sender cannot write.
- **Groups**: up to 30 members. The creator is the admin and is the only one who can invite, remove
  members and rename. Invited people decide for themselves. When the admin leaves, the longest-standing
  member becomes admin.
- **Blocking** works in both directions for new messages and new conversations, hides the direct
  conversation from the person who blocked, and declines a pending request. In groups, messages from
  someone the reader blocked are shown as hidden.
- **Reports** of a message (only one the reporter can read) or a user go to the `flags` table and are
  reviewed by hand, like feed reports.
- **Shared posts**: a message stores only the post id. Each time a reader loads the message, the
  server checks that the post is published and that neither side blocked the other; otherwise the
  reader sees "the clip is no longer available". Unpublishing a post therefore withdraws it from every
  conversation, and the clip itself is still served only by the feed's own playback check.
  Analyses cannot be shared in chat; they are shared only through the doubles invite.
- Limits: 2,000 characters per message, 30 messages per minute per member, 20 new direct
  conversations and 10 new groups per member per day.

### "קובעים משחק"

A card inside a conversation with court (from the shared court directory), date and time, number of
players (2 to 12) and an optional note. Any active member can create one and is its organizer and
first player. Members join or withdraw; the organizer can edit or cancel.

- **It coordinates attendance only.** The card says so; nothing is booked with a club.
- **Israel time**: the time is entered and shown as Israel time (`Asia/Jerusalem`, including daylight
  saving) whatever the device's time zone is, and stored as UTC.
- **The last place**: joining is one SQL statement that inserts the player only if the number of
  players is below the capacity of an open game at that instant. D1 runs statements one at a time, so
  two people confirming together cannot both get the last place; the second is told the game is full.
  The same guard stops the organizer from lowering the capacity below the number already in.
- Leaving or being removed from the conversation frees the member's place in its open games.

### Transport, as built

Plain requests over D1, no new infrastructure:

- Messages are fetched **only while a conversation is open and the page is visible**: every 4 seconds,
  asking only for messages after the last id seen and games changed since the last answer.
- The conversation list refreshes every 30 seconds while it is on screen.
- The unread badge is fetched when the app opens, when it becomes visible again, on navigation, and
  every 60 seconds while visible. Nothing is requested while the app is in the background.
- History is paginated by message id (30 per page).

Rough budget on Workers Free (100,000 requests per day): one person with a conversation open uses
about 900 requests per hour. That is fine for a beta of tens of people and would not be for hundreds
chatting at once. Before that point, move message delivery to a WebSocket held by a Durable Object
(SQLite-backed Durable Objects are on the Free plan). That is a code change and a new binding in
`wrangler.jsonc`, not a paid service; nothing was provisioned for it.

Not built: push notifications when the app is closed (needs Web Push and a service worker), images in
chat, message editing and deletion by the author, and read receipts.

## Followers, private profiles and who may see a post (branch `feat/rallyalley-social`)

Not deployed. Migration `0007_social.sql` is additive: every existing profile stays public.

- **One rule** (`canSeeSql` in `web/src/worker/social.ts`): a member sees another member's posts if
  nobody blocked anybody and, when the author's profile is private, the viewer follows with an
  approved request. The author always sees their own. "Public" means visible to signed-in members;
  nothing is visible signed out.
- **Where the rule is asked**: the feed and the per-member feed, the direct post address
  (`/api/posts/:id`, also for likes, comments and flags), the followers and following lists, the
  preview of a post shared into a chat (per reader, each time messages are loaded), sharing a post
  into a chat, and the media route.
- **Media links** are `/pm/<post>/<viewer id>/clip.mp4|poster.jpg`, signed for an hour. The signature
  only proves the link was issued to that viewer. On every request, including range requests, the
  Worker checks again that the post is published, that the viewer still has a live session, and that
  the rule above still holds for them. Removing a follower, blocking, switching to private, signing
  out everywhere, unpublishing and deleting the account therefore stop links that were already issued.
  The check does not require the cookie on the media request itself, so a link forwarded to somebody
  else works for up to an hour **while the member it was issued to still has access**. The author's
  own preview link (`/pm/<post>/a/...`) is unchanged.
- **Follows** (`follows`, state `pending` or `active`): following a public profile is immediate, a
  private one creates a request. The owner accepts or declines; the requester can withdraw. Asking
  again never turns a pending request into an approved one. Removing a follower deletes the row
  without telling them. Making a profile public approves whoever is waiting. Blocking deletes the
  follows in both directions and unblocking does not restore them. 200 new follows a day per member.
- **Private profile seen by a stranger**: display name, handle, picture, the three counts and
  `restricted: true`; every detail field is null. A member who blocked the viewer answers 404.
- **Separate permissions**: following opens posts only. Private analyses, their media and doubles
  shares still go through `video_shares` and the owner check; a test asserts a follower gets 404.
- **Avatars**: `PUT /api/profile/avatar`, at most 600 KB; the type is taken from the bytes (JPEG, PNG,
  WebP), not from the header. Served to signed-in members only, never across a block.
- **Link previews**: `/p/<post>` and `/u/<username>` answer with one generic RallyAlley card and a
  redirect into the app. The route never reads the database, so it cannot leak a caption, an author,
  a poster or whether the post exists.
- **Connected devices**: `GET /api/sessions` (row ids, never token hashes), end one or all others.
- **Account deletion** (`deleteAccount`): only where `ACCOUNT_DELETION` is `"on"` (local and tests;
  not set in production). Needs the password again and the member's own username typed out; 5 wrong
  passwords in 15 minutes lock the attempt. Order: sessions and published state first, then posts,
  analyses (with partners' copies) and the avatar from R2, then the rows. The `users` row stays with
  every identifying column emptied and `deleted_at` set, so messages keep an author that names nobody.
  Policy questions for the owner are in `docs/legal/README.md`.

## Second-hand rackets ("מחבטים יד שנייה")

Members list a used padel racket; buyers contact the seller through RallyAlley chat. The app takes no
payment, holds no money and does not inspect rackets. It shows what the seller stated.

- **Who sees what.** The marketplace is for signed-in, verified members. A draft and its photos are served
  to the seller only. Published and sold listings are visible to members, never across a block in either
  direction, and never after the seller's account is deleted.
- **Five photos.** `front`, `back`, `right`, `left`, `top`, one R2 object each under
  `listings/<listing>/<angle>`. `POST /api/market/:id/publish` refuses with `photos_missing` and the list
  of missing angles until all five objects exist; the form's own check is a convenience. A published
  listing's photo can be replaced, not removed. Type is sniffed from the bytes (JPEG, PNG, WebP), 3 MB each.
- **Stated facts.** Brand, model, shape, price in ILS, description, condition, a damage answer (either
  "no damage known to me" or a description of the wear, cracks, chips or repairs; never assumed), and
  matches played (exact, approximate or unknown).
- **Ownership.** Edit, publish, mark as sold, unpublish, delete and photo upload all look the listing up
  by `id AND user_id`; anyone else gets 404.
- **Contact.** `POST /api/chat/direct {username, listingId, body}` sends an ordinary message that carries
  the listing. The existing rules apply unchanged: first contact is a message request, three messages
  before acceptance, no contact across a block. Each reader's right to see the linked listing is checked
  when they load the conversation; otherwise the card reads "not available".
- **Reports.** `POST /api/flags {targetType: 'listing'}` goes to the same `flags` table (migration 0008
  rebuilds it with the same rows to allow the new target type). A reported listing is hidden from the
  reporter. There is still no moderation console: flags are read from D1 by the owner.
- **Deletion.** Deleting a listing removes its photos from R2. Deleting an account removes its listings.

### 360° view of a listing

A listing with all five photos offers two views of the same photos: "תמונות מקור" (the original photos, the default) and "תצוגת 360°".

- The 360° view is an approximate preview built in the buyer's browser from the five photos, when the buyer opens it. Nothing is processed or stored on the server, so publishing never waits for it and it does not depend on the video analysis service.
- It reads the photos through the same listing photo route as the gallery, so the same rules apply: drafts are owner-only, deleted listings stop serving, blocks are respected. A replaced photo has a new address, and the preview is rebuilt from it.
- Each photo is placed only on the surfaces that faced its camera. Anything nobody photographed (the underside of the head, the end of the handle) and any photo the viewer could not place is drawn hatched. Pixels are never repaired, filled in or invented.
- There are two ways of reading the photos. When the racket stands clear of a plain background, its own outline is read from the front photo and each photo is cut out. For an ordinary hand-held photo (a room behind the racket, a hand on the grip, the racket filling the picture) nothing is cut out: the general outline for the shape the seller stated is placed where the head's outline is in the photo. In that case the grip is drawn hatched, because a hand usually covers it; a little of the photo's background may show near the racket's edge; and both are said under the viewer.
- A top-edge photo is placed only when the edge lies across the photo. Seen end-on (the racket pointing away from the camera) nothing in the photo says which side is the front, so it is left out and named under the viewer; the original stays one tap away.
- It is labelled "הדמיה משוערת לפי תמונות המחבט", tells buyers to judge condition from the original photos, and opens the matching original from every quick view.
- If the racket cannot be found in the front photo, a photo fails to load, or the device has no WebGL, the original photos are shown with a one-line explanation.
- Assumptions: the thickness is a fixed typical value, not measured. "Right side" is the racket's right when its front faces you. Edge photos are taken to be the same way up as the front photo, and the top photo to be taken with the front face toward the photographer. A seller who shot them differently gets an edge shown the other way round; the original photos are unaffected.
