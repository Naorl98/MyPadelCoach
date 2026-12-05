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
| 4 | Bottom bar | Tap every tab | Each opens; in Hebrew the order from the right is market, coach, add, feed, chat |
| 5 | Feed | Scroll, open a post, play the clip, open the comments | Video plays; comments load |
| 6 | Profile | Tap the avatar, open your profile, followers and settings | Each screen opens |
| 7 | Market | Open a listing, open the 360° view, rotate it | Photos load; the view rotates with one finger |
| 8 | Chat | Open a conversation and send a message | Message appears; the unread badge updates |
| 9 | Venues | Open the venue directory and one venue | Details and quick actions show |
| 10 | Coach | Open an existing analysis report and play a finding | Video jumps to the moment of the finding |
| 11 | Upload | Tap the plus, choose a short video for analysis | Upload progress moves and completes (processing may wait for the analysis service) |
| 12 | Language | Switch to English in settings, then back to Hebrew | Text and layout direction flip at once; closing and reopening the app keeps the language |
| 13 | Upload, large | Upload an analysis video larger than 16 MB (a minute or more of phone video) | Progress moves steadily through the whole file and completes |
| 14 | Upload, resume | Start step 13 again with another video, close the app halfway, reopen, choose the same video | The upload continues from where it stopped instead of starting at 0% |
| 15 | Feed clip | Tap the plus, post a short clip to the feed | The post opens and its clip plays |
| 16 | Photo | Change your profile picture (or a listing photo) | The new picture shows |

Steps 13 to 16 were added with phase 2, which replaced the uploaders. Delete test posts and analyses afterwards.

## Result

| Date | Commit | Phone and OS | Result | Notes |
|---|---|---|---|---|
| 5 Dec 2026 | `be57220` | | Works | Baseline, before the restructure |
| 5 Dec 2026 | `c1c04bb` | | Works | After phase 1 (app detached from `web/`, Metro config removed) |
| 5 Dec 2026 | `8926ab5` | | Works | After phase 2 (core layer, one uploader). Analysis steps skipped: the analyzer is being switched off |
