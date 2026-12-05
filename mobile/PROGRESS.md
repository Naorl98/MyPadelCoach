# VolleyAlley native app: progress log

Branch `feat/vibora-mobile`, started from `feat/rallyalley-market` at 35c7f34. Newest entry last.

- Brand: icon mark drawn as code (`mobile/brand/generate.mjs`), SVG sources in `mobile/brand`, PNGs in `mobile/assets`.
- Expo SDK 58 app in `mobile/` (Expo Router). Shares types, strings and the API definition with `web/src`.
- Session: the app reads the `mpc_session` cookie from the sign-in response, keeps it in secure storage and sends it in a Cookie header. No Worker change. Tests: `npm test` in `mobile/`.
- Shell: fixed bottom bar (פיד, המאמן שלי, העלאה, יד שנייה, צ׳אט from the right), avatar top right, Hebrew by default, English switch.
- Marketplace: browse, listing page, seller flow with five photos, 360° view in a web view.
- Chat: conversations, requests, groups, shared clips and listings, game cards.
- Feed, profile and settings, My Coach: written; opened in the browser preview only (see below).

## Checked in the browser preview against the production Worker (not an iPhone test)

Registration, e-mail code, session restore after reload, sign-out, sign-in. Seller: draft, five photos, missing-field
report, save, preview, publish, edit, replace one photo, mark sold, delete. Buyer (separate account): sees the published
listing, gets 404 for the draft and each draft photo. 360°: one-finger rotate and tilt, pinch zoom, reset, original photo
from each of the five views. Chat: contact seller, message request, accept, reply. Every feed, coach and profile screen
opens without an error; language switch flips the layout; the avatar stays top right.

Test data (two accounts, one listing, one conversation) was removed afterwards.

## Not checked: needs an iPhone

- Reading the session cookie from the sign-in response on iOS, and the keychain after a cold launch.
- Camera, photo library, HEIC photos and their orientation; avatar and listing photo upload through the native uploader.
- 360° gestures inside the native web view.
- Video: picking and recording, the multi-part upload of large files, playback with the session header, seeking from findings and comments.
- Keyboard and safe areas on a real screen.
- Posting a clip, comments, likes, follows, groups and game cards were not exercised with data.

## My Coach, 3 Dec 2026 (branch `feat/vibora-analysis`)

The report opens with the last exchange and a play button, then the clip timeline, then findings. The picker shows
the players the analysis found (at most four); one tap on yourself assigns the partner and both opponents, and a tap
on the partner swaps the two. Checked in the browser preview against a local Worker with a real analysed clip
(`PREVIEW_SERVER=http://127.0.0.1:5173 node scripts/preview.mjs`). Not run in a simulator or on an iPhone: video
seeking from the play button and the tap targets on the small far-side players still need a device.

## Sign-in bounced back to the sign-in screen, 3 Dec 2026

Cause: requests were sent with `credentials: 'include'` and with the stored session in a `Cookie` header. On iOS
React Native first writes the cookies of the system jar into the request and then adds the app's headers
(`RCTNetworking.mm`, `addValue:forHTTPHeaderField:`), so after signing in the header read
`mpc_session=a,mpc_session=a`. The Worker reads that as one unknown session and answers 401 `sign_in_required`,
and the app signed out. Signing in itself worked because the jar was still empty.

Fix: the stored session is the only credential (`credentials: 'omit'`), the system jar is emptied at start, a 401
only ends the session it was sent with, and a failed "who am I" no longer signs anyone out.

Established by reading the React Native source and by `test/client.test.ts`, which models the jar. Not run on an
iPhone or a simulator.

## Build

`npx expo export -p ios` bundles; `npx expo-doctor` passes. No EAS project exists yet and nobody is signed in to EAS on
this machine. See README, section "iOS build", for the three steps that need the Expo and Apple accounts.

## Left for later

Website only for now: court marking, proposal boundaries and the points editor in a report, posting a clip from an
analysis, the level questionnaire, changing the sign-in e-mail, account deletion. In-app recording for a feed clip is switched off (`CAN_RECORD` in `feed/compose.tsx`).

## Highlight reel, venue communities, the name VolleyAlley, 5 Dec 2026

- Name: the app shows "VolleyAlley" (`app.json` name, display name and permission texts, `BRAND`, the wordmark in two
  tones). Slug, scheme, bundle identifier, package, storage keys and addresses keep their old values.
- Highlight reel: a section on my profile, the editor at `me/reel.tsx` (sources, automatic creation, the exact draft,
  excerpts, publishing after the rights confirmation), and the published reel on another member's profile.
  `lib/reelEdit.ts` holds the editing rules, `lib/videoUpload.ts` sends a new source with the parts code of an analysis upload.
- Venue communities: a section in the chat list, the directory (`chat/venues.tsx`), the venue page (`chat/venue.tsx`),
  and in a community's conversation the venue card with its quick actions (`ui/venue.tsx`, `lib/venueLinks.ts`: links only).
  The match proposal form fixes the place inside a community and adds a court number and a level.
- Checked with `npx tsc --noEmit` and `npm test` only. Not run on a phone or a simulator.

### Native build status, 5 Dec 2026

- Browser preview (`npx expo export -p web`, `scripts/preview.mjs` against a local Worker, 390 px): profile reel section,
  reel editor with the draft and its excerpts, chat list with the communities section, venue directory, and a community
  conversation with the venue card, its quick actions and a match proposal all render with no page errors. This is the
  React Native code in a browser. It is not a simulator or device run.
- Android: EAS build `8a66b8c5-75eb-40ea-b03a-68076cf9b275`, profile `preview` (internal distribution), version 0.1.0 (1),
  commit `fbac9e2`. EAS generated and holds the keystore. See the build page for the result and the install link:
  https://expo.dev/accounts/naorl98/projects/vibora/builds/8a66b8c5-75eb-40ea-b03a-68076cf9b275
- iOS: not built. `eas build --platform ios --profile preview --non-interactive` stops with "EAS CLI couldn't find any
  credentials suitable for internal distribution. Run this command again in interactive mode." The outstanding step is
  `npx eas-cli build --platform ios --profile preview` in a terminal, signing in with an Apple Developer account so EAS
  can create the distribution certificate and an ad hoc profile with the test devices (`eas device:create`).
- No TestFlight or Play internal testing track exists for this project, so nothing was submitted.
