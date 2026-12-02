# RallyAlley redesign: current-app audit and screen inventory

Baseline: live MyPadelCoach, commit `9b2b8f3`, Worker version `145ae5ee`. Read from the code on
2 Dec 2026. "Works" means the control exists and is wired to a working endpoint; it does not mean
it was re-tested for this audit unless a section of `docs/results.md` says so.

Nothing in the live interface was changed for this document. Implementation waits for design approval.

## 1. Figma status

File: `RallyAlley — app redesign` (in the Figma drafts of the connected account),
https://www.figma.com/design/TNljdP5Su6uDGPwHMPiUzt

Built so far, all editable:

* 21 colour variables and 13 size variables (spacing, radius, tap target), each with a scope and a
  CSS name; 11 text styles (Karantina for display and timestamps, Assistant for text); one sheet shadow.
* 24 icon components, the wordmark on light and on night, the app icon.
* Component sets with variants: Button (5 styles x default / loading / disabled), Chip (filter,
  court tag, timestamp; default / selected), Avatar (3 sizes), StatusPill (queued, processing,
  awaiting input, partial, complete, error, restricted), FollowButton (follow, requested, following,
  follow back).

Not built: screens, the six prototype flows, motion, desktop, the marketplace page. None of the
components has been looked at in a screenshot yet.

**What blocked it.** The connected Figma account is on the Starter plan with a View seat. After
seven tool calls the Figma connector answered: "You've reached the Figma MCP tool call limit on the
Starter plan." Two more limits of the same plan showed up earlier: a file can have 3 pages (the brief
needs more; the file now has "screens, flows, audit", "library" and "marketplace"), and a variable
collection can have 1 mode (so no dark mode set). To continue in Figma the account needs a paid plan
with a Full or Dev seat, or the limit has to reset. Upgrading is a billing decision and was not made.

## 2. Design direction (proposal, for approval)

* **The one bold element: the alley.** Under every clip runs a rail with a tick for each piece of
  timestamped feedback. Tapping a tick or a time chip seeks the clip. The same double line is the
  doubled "l" in the wordmark and the app icon.
* **Colour.** Night `#0C1524` around video, turf blue `#1B5BD0` for actions, ball yellow `#D6F23A`
  only for time and the upload button, cool glass grey `#EEF2F6` for the page. AI-coach feedback has
  its own violet `#5B3FD6` and a label, so it is never mistaken for a member's comment.
* **Type.** Karantina (condensed Hebrew display) for the wordmark, large titles and timestamps;
  Assistant for everything read as text. Both cover Hebrew and Latin.
* **Brand line.** "מעלים נקודה. מקבלים עוד זווית." / "Share the point. Get another take."

## 3. What exists today

| Area | Works today | Missing for the brief |
| --- | --- | --- |
| Registration, sign-in | e-mail + password, mailed code, resend, recover and reset password, change e-mail and password endpoints | lands on "המאמן שלי", not the feed; no session list; destination after sign-in from an invitation needs a check |
| Navigation | fixed bottom bar, 4 tabs: המאמן שלי, הפרופיל שלי, פיד, צ׳אט; safe-area padding; bar hides while the keyboard is open | new order פיד, המאמן שלי, העלאה, צ׳אט; avatar menu top right; upload as a tab with two paths |
| Upload | private analysis upload with progress (resumable parts); feed post from an upload or from an analysis, with trim, caption, court tag, attached findings, draft -> publish / unpublish | one entry point with two labelled paths; a "what others will see" confirmation with the permission statement |
| AI report | stages with progress, point proposals and review, player selection, court marking, findings with watch buttons, history list, retry, cancel, delete | states are told apart by text only in places; queued vs processing; redesign |
| Doubles sharing | private share by link and QR (`SharePanel`), shared report recomputed for the partner | visual redesign only |
| Profile | own profile edit: display name, city, age, gender, hand, style, favourite courts, level questionnaire; per-field visibility; a community view of another member limited to visible fields | avatar image; posts, followers and following on the profile; public / private profile |
| Feed | posts with clip, author, court, likes, comments, one level of replies, timestamped feedback (`kind = feedback`, `at_s`), flag a post or comment, share to chat | follow action; label for AI vs member feedback; autoplay rules (today: native controls, no autoplay, so nothing to stop when a clip leaves the screen); seek from a timestamp needs a check |
| Relationships | block and unblock (chat), report | follow, unfollow, request, accept / decline, remove follower: no table, no endpoint |
| Visibility | every signed-in member sees every published post; playback links are signed and expire | private profiles; server checks per follower on feed, profile, direct link, poster and playback; revoking links already issued |
| Chat | direct and group, message requests (3 messages before acceptance), accept / decline, shared feed posts, game cards, unread count, leave, add members; composer sticks above the keyboard | return from a shared post to the conversation that opened it |
| Settings | none as a screen; Hebrew by default, English only through `?lang=en` (remembered on the device) | the whole settings home, sessions, notification preferences, reduced-motion switch |
| Accessibility | RTL throughout, one `prefers-reduced-motion` rule, safe areas | reduced-motion coverage for new motion; accessibility statement |
| Legal | consent texts inside the upload and post forms; `docs/community.md` describes the community rules for developers | Terms, Privacy Policy, Community Guidelines, Accessibility Statement: none exist as documents |
| Delete account | delete a video (with its derived files) | no account deletion |
| Brand | "MyPadelCoach" in the page title, top bar, sign-in and three e-mail subjects; no social-preview tags | RallyAlley everywhere user-facing; preview tags and image |

Data that already exists and the redesign can reuse: `users` (profile fields, `visibility_json`),
`posts`, `post_likes`, `comments`, `flags`, `blocks`, `conversations`, `messages`, `games`,
`video_shares`, `sessions`, `courts`, `level_assessments`. New tables the brief implies: follows
(with a pending state), profile privacy, account-deletion records, notification preferences.

## 4. Screen inventory for the prototype

Mobile, Hebrew RTL, 390 px wide. S = new screen, R = redesign of an existing one.

| # | Screen | Type | States to draw | Flow |
| --- | --- | --- | --- | --- |
| 1 | Entry and sign-in | R | default, error, loading | - |
| 2 | Registration | R | default, field error | - |
| 3 | E-mail code | R | default, wrong code, resend wait | - |
| 4 | Feed | R | loading, empty, error, populated | 1, 3, 5 |
| 5 | Clip expanded with the feedback rail | R | playing, paused, seeked to a timestamp | 1 |
| 6 | Feedback composer with a captured timestamp | R | empty, typing with keyboard, sending | 1 |
| 7 | Avatar menu | S | open | 4, 6 |
| 8 | Upload menu (two paths) | S | open | 3 |
| 9 | Publish to feed: pick, trim, preview, caption, court, findings | R | uploading, processing, draft, failed | - |
| 10 | Private analysis: upload and processing | R | queued, processing, failed | 3 |
| 11 | AI report | R | awaiting input, partial, complete, footage cannot support findings | 3 |
| 12 | Publish an excerpt: choose segment and findings | R | default | 3 |
| 13 | "What others will see" and permission confirmation | S | default, permission unchecked | 3 |
| 14 | My profile | R | default, private badge | - |
| 15 | Another member's profile | R | public, private and not following (restricted), requested, following, blocked | 2, 4 |
| 16 | Follow requests | S | empty, with requests | 2 |
| 17 | Followers and following lists | S | empty, populated, remove-follower confirmation | - |
| 18 | Settings home | S | default | 4, 6 |
| 19 | Privacy settings | S | public, private | - |
| 20 | Blocked accounts | S | empty, populated | 4 |
| 21 | Block and report confirmations | R | block, report reasons, sent | 4 |
| 22 | Sessions | S | this device, other devices | - |
| 23 | Help and legal index | S | drafts marked as drafts | - |
| 24 | Delete account: consequences | S | default | 6 |
| 25 | Delete account: re-authenticate | S | default, wrong password | 6 |
| 26 | Delete account: final confirmation | S | default, typed confirmation | 6 |
| 27 | Chat list | R | empty, requests, populated | 5 |
| 28 | Conversation with a shared post and a game card | R | keyboard open, request pending | 5 |
| 29 | Post opened from chat with "back to the conversation" | R | visible, no longer visible to you | 5 |
| 30 | Doubles share: link and QR | R | active, revoked | - |

Also: the feed and the report at desktop width, the feed in English, a motion page (upload menu,
clip expand, timestamp jump, like, finding reveal, each with a reduced-motion version), and the
marketplace concept on its own page, outside the release.

## 5. Decisions the design needs from the owner

1. Account deletion: what happens to messages in other people's conversations (proposal: the text
   stays, the author shows as "משתמש שנמחק") and to published posts (proposal: removed with their media).
2. Removing a follower or blocking has to cut playback links already issued. Today links are signed
   with an expiry and no per-viewer check, so this needs either very short links or a server check on
   every media request; the second is the proposal.
3. Notifications: the app has no push or e-mail notifications apart from account mail. The settings
   screen can only list what exists unless notifications are added to the release.
4. Legal drafts need a named reviewer before they are published as official documents.
