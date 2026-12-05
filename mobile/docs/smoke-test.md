# Phone smoke test

A quick pass on a real phone to confirm the app still works after a structural change. Takes about
ten minutes. Run it after phases 1, 3 and 4 of the restructure, and before any build is shared.

The app talks to the live beta server, so use a test account and keep posts private or delete them
afterwards.

## Start

From `mobile/`: `npx expo start -c`, then scan the QR code with Expo Go (SDK 58). The phone and the
computer must be on the same network; otherwise use `npx expo start -c --tunnel`.

## Steps

Write down the step number and what you saw for anything that fails.

| # | Area | Do | Expect |
|---|---|---|---|
| 1 | Start | Open the app | Splash, then the sign-in screen or your feed. No red error screen |
| 2 | Sign-in | Sign out from settings, then sign in again | Feed opens; closing and reopening the app keeps you signed in |
| 3 | Password | On sign-in, tap "forgot password", enter your address | Confirmation message; the mail arrives |
| 4 | Bottom bar | Tap every tab | Four items; in Hebrew the order from the right is market, add, feed, chat. No coach tab |
| 5 | Feed | Scroll, open a post, play the clip, open the comments | Video plays; comments load |
| 6 | Profile | Tap the avatar, open your profile, followers and settings | Each screen opens |
| 7 | Market | Open a listing, open the 360° view, rotate it | Photos load; the view rotates with one finger |
| 8 | Chat | Open a conversation and send a message | Message appears; the unread badge updates |
| 9 | Venues | Open the venue directory and one venue | Details and quick actions show |
| 10 | Hidden parts | Tap the plus; open your profile | The sheet offers a feed clip and a racket listing only (no analysis); your profile has no highlight-reel section |
| 11 | Feed clip, small | Tap the plus, post a clip shorter than 16 MB | Progress completes, the post opens and its clip plays |
| 12 | Language | Switch to English in settings, then back to Hebrew | Text and layout direction flip at once; closing and reopening the app keeps the language |
| 13 | Feed clip, large | Post a clip larger than 16 MB (up to 300 MB, about a minute or more of phone video) | Progress moves steadily through the whole file and completes |
| 14 | Listing photos | Create a listing and add all five photos | Each photo shows its progress and appears; the 360° view works with them |
| 15 | Photo | Change your profile picture (or a listing photo) | The new picture shows |

Steps 10, 11, 13 and 14 changed in phase 3: video analysis and highlight reels are switched off, so their steps were replaced. Delete test posts and listings afterwards.

## Result

| Date | Commit | Phone and OS | Result | Notes |
|---|---|---|---|---|
| 5 Dec 2026 | `be57220` | | Works | Baseline, before the restructure |
| 5 Dec 2026 | `c1c04bb` | | Works | After phase 1 (app detached from `web/`, Metro config removed) |
| 5 Dec 2026 | `8926ab5` | | Works | After phase 2 (core layer, one uploader). Analysis steps skipped: the analyzer is being switched off |
| 5 Dec 2026 | `0f6c4aa` | | Works | After phase 3 (feature APIs, analysis and reels switched off). Steps 4, 10, 11, 13, 14, 15 checked. Feed upload is slow even for short clips; a large video gets the first 15 s selected by default |
