# Production plan: mobile app (iOS and Android)

Written 5 December 2026 from a review of branch `feat/vibora-analysis` (commit `4bc3652`).
It lists what has to be done before the app can be submitted to the App Store and Google Play, in the order to do it.

> **Status, 5 December 2026.** Two decisions since this was written are not yet reflected below:
>
> - **S0 is covered.** The company already has its Apple and Google developer accounts and a D-U-N-S number.
> - **The backend moves to AWS**, at the lowest cost that works. S1 and the Cloudflare-specific stories (D1, D2, E1) will be rewritten for AWS.
>
> Work started before S1: the mobile app is being restructured on branch `refactor/mobile-standalone`
> (`mobile/docs/refactor-baseline.md`), and CI now runs on every push (story D3).

## How to read this

- **Epic**: an area of work (A to H). A story's letter is its epic.
- **Story**: one piece of work with a "done when" check. IDs are stable; refer to them in commits and tickets.
- **Sprint**: the order of execution. Sprints are two weeks unless stated.
- **Priority**: P0 blocks store submission or breaks the product. P1 is needed for a safe launch. P2 can follow after launch.

Totals: 76 stories, of which 38 are P0, 29 are P1 and 9 are P2.

Assumptions: the sprint order reflects dependencies, not measured capacity. Nothing here is estimated in points.
Seven sprints is about 13 weeks and assumes two to three engineers; a smaller team should keep the order and stretch the dates.
Legal items (C8, C9, C12) need a lawyer's decision; the plan only schedules them.

## Sprint overview

| Sprint | Length | Goal | Stories | P0 |
|---|---|---|---|---|
| S0 Kick-off and long-lead items | 1 week | Everything with an external waiting time is started. | 5 | 4 |
| S1 Foundations | 2 weeks | Company-owned infrastructure with a staging environment, and first native builds. | 11 | 9 |
| S2 Device proof and media reliability | 2 weeks | Every screen has been used on real phones and long videos no longer fail. | 10 | 5 |
| S3 Compliance core | 2 weeks | The server side of what the stores require exists. | 11 | 8 |
| S4 Compliance finish and backend hardening | 2 weeks | Compliance is complete and the backend is safe to open to the public. | 13 | 4 |
| S5 Mobile production features | 2 weeks | The app behaves like a shipped product. | 12 | 3 |
| S6 Release | 2 to 3 weeks | Approved in both stores. | 5 | 5 |
| BL After launch | Backlog | Improvements that do not block the first release. | 9 | 0 |

## Epics

| Epic | Name | Outcome | Stories |
|---|---|---|---|
| A | Accounts and ownership | Company accounts, final identifiers and a domain, so nothing permanent sits under a personal account. | 7 |
| B | Device proof | The app signs in, uploads and plays video on real iPhones and Android phones, and the analysis is checked on real footage. | 5 |
| C | Store compliance | Moderation, account deletion, age limit, legal pages and store forms that Apple and Google require. | 15 |
| D | Backend and infrastructure | Paid plan, staging, CI, backups, limits and the reliability fixes in the Cloudflare Worker and database. | 14 |
| E | Media service | The video-analysis service runs on a real host, survives long videos and cleans up after itself. | 12 |
| F | Mobile production features | What a shipped app needs: recovery, crash reports, reliable uploads, push, deep links, updates. | 14 |
| G | Code structure | Shared package, lint and tests, so two clients can be changed safely. | 4 |
| H | Release | Store listings, a testing round, monitoring, support process and submission. | 5 |

## S0: Kick-off and long-lead items (1 week)

**Goal:** Everything with an external waiting time is started.

**Exit check:** D-U-N-S requested, both developer enrolments submitted, final identifiers decided, default branch protected.

| ID | Story | Epic | Done when | Priority |
|---|---|---|---|---|
| A1 | Register a company D-U-N-S number | Accounts and ownership | Number issued and visible to Apple and Google | P0 |
| A2 | Enrol in the Apple Developer Program as an organisation | Accounts and ownership | Account active and team members invited | P0 |
| A3 | Create a Google Play organisation account | Accounts and ownership | Account verified | P0 |
| A4 | Decide the final app name, bundle ID, Android package, URL scheme and domain | Accounts and ownership | Decision written down and set in app.json; no personal handle or old brand name left in any identifier | P0 |
| A7 | Make one branch the default and protect it | Accounts and ownership | main exists with required reviews; stale branches archived | P1 |

Notes:

- Start collecting real match footage for B5 (20 clips, 2 full matches).
- Brief legal counsel for C9, C8 and C12; drafts take weeks.

## S1: Foundations (2 weeks)

**Goal:** Company-owned infrastructure with a staging environment, and first native builds.

**Exit check:** Staging and production run on company accounts on the paid plan; the media service runs in its container on a real host; a development build installs on an iPhone and an Android phone and signs in with a token.

| ID | Story | Epic | Done when | Priority |
|---|---|---|---|---|
| A5 | Move Cloudflare, EAS, Resend and Google API keys to company accounts | Accounts and ownership | No production resource under a personal account; all secrets rotated | P0 |
| A6 | Set up a custom domain for the API and website | Accounts and ownership | App, mail and shared links use the company domain, not workers.dev | P0 |
| D1 | Move to the Workers Paid plan | Backend and infrastructure | Plan active; CPU and subrequest limits no longer hit by login or cron | P0 |
| D2 | Create a staging environment | Backend and infrastructure | Separate Worker, database, bucket and queue; top-level config can no longer deploy local mode over production | P0 |
| D3 | Set up a CI pipeline | Backend and infrastructure | Type check, lint and tests run on every pull request for web, mobile and media service | P1 |
| G2 | Add lint configuration | Code structure | Lint runs locally and in CI for web and mobile | P1 |
| B1 | Replace cookie scraping with token authentication | Device proof | Login returns a token in the response body; the app sends Authorization: Bearer; the web cookie flow still works | P0 |
| B2 | Make the server address configurable per build | Device proof | Development, staging and production builds point at different servers through EAS profiles | P0 |
| B3 | Produce iOS and Android development builds | Device proof | Both install and launch on physical phones | P0 |
| E1 | Choose and set up hosting for the media service | Media service | Service runs on a real host with a fixed address; the laptop and tunnel are retired | P0 |
| E2 | Build the Docker image and fix the work-directory paths | Media service | Image builds in CI; clips and reels succeed inside the container | P0 |

Notes:

- The iOS build in B3 needs an Apple Developer account. If the organisation enrolment (A2) is not finished, the iOS half of B3 moves to S2.

## S2: Device proof and media reliability (2 weeks)

**Goal:** Every screen has been used on real phones and long videos no longer fail.

**Exit check:** Device checklist complete with bugs filed; a 30-minute video is analysed end to end on the hosted service; crashes reach Sentry; shared code lives in its own package.

| ID | Story | Epic | Done when | Priority |
|---|---|---|---|---|
| B4 | Run a device test pass of every screen | Device proof | Checklist covers sign-in, camera, photo library, HEIC, upload, playback, seeking, keyboard and the 360° view; every bug is filed | P0 |
| E3 | Send heartbeats during download and normalise | Media service | A 2 GB upload on a slow link completes without being marked stale | P0 |
| E4 | Bound memory in the camera stage | Media service | A 90-minute match stays under the memory of the chosen host | P0 |
| E5 | Add timeouts and cancellation to every FFmpeg call | Media service | Every subprocess has a timeout and stops when the job is cancelled | P1 |
| E8 | Clean up the work directory | Media service | Failed and orphaned job folders are removed automatically; a full disk cannot wedge the service | P1 |
| E9 | Pin dependencies and add a health check | Media service | Lock file committed; the container reports health | P1 |
| F1 | Password recovery in the app | Mobile production features | A user can reset a password without opening the website | P0 |
| F2 | Crash reporting and an error boundary | Mobile production features | Sentry receives crashes with readable stack traces from both platforms | P0 |
| G1 | Move shared code into its own package | Code structure | web and mobile import from a shared workspace; the Metro resolver workaround is removed | P1 |
| D4 | Deploy pipeline that runs migrations first | Backend and infrastructure | One workflow migrates, then deploys; rollback steps are documented | P1 |

## S3: Compliance core (2 weeks)

**Goal:** The server side of what the stores require exists.

**Exit check:** An admin can remove content and suspend a user through the API; account deletion works in staging from inside the app and from a web page; under-13 registration is refused.

| ID | Story | Epic | Done when | Priority |
|---|---|---|---|---|
| C1 | Admin moderation API | Store compliance | An admin can list reports, remove a post, comment, listing, reel, avatar or message, and suspend a user | P0 |
| C3 | Replace username-based admin with a role | Store compliance | Admin is a column on the user, not a name match; reserved usernames are blocked at registration | P0 |
| C4 | Filter objectionable content on posting | Store compliance | Text and uploads pass a basic filter before they are published | P0 |
| C5 | Rewrite account deletion as a background job | Store compliance | Deletion is queued, resumable, removes all media, and is enabled in production | P0 |
| C6 | In-app account deletion screen | Store compliance | A user can delete the account from settings without leaving the app | P0 |
| C7 | Public web page for account deletion | Store compliance | The URL works without the app installed, for the Play listing | P0 |
| C8 | Raise the minimum age to 13 with a neutral age screen | Store compliance | Server and app refuse under-13 registration; the EU rule is decided with counsel | P0 |
| C10 | Consent at sign-up | Store compliance | Registration requires accepting the terms and privacy policy, with links to both | P0 |
| D7 | Fix job retry logic | Backend and infrastructure | Ingest gives up after a bounded time; clip and reel attempts are not spent on a busy answer | P1 |
| D8 | Send queue batches in chunks of 100 | Backend and infrastructure | Analysis with more than 100 points enqueues without an error | P1 |
| D11 | Enforce request body size without Content-Length | Backend and infrastructure | Oversized JSON bodies are rejected on every route, including login and register | P1 |

## S4: Compliance finish and backend hardening (2 weeks)

**Goal:** Compliance is complete and the backend is safe to open to the public.

**Exit check:** Moderation screen in use; final legal pages live on the company domain; restore rehearsed once; quotas and rate limits enforced; large uploads survive backgrounding.

| ID | Story | Epic | Done when | Priority |
|---|---|---|---|---|
| C2 | Admin moderation screen | Store compliance | Web page with the report queue, actions and action history | P0 |
| C9 | Final terms, privacy policy and community rules | Store compliance | Reviewed by counsel, hosted on the company domain, draft banner removed from the app | P0 |
| C11 | Child safety standards page and contact | Store compliance | Published page and a named contact entered in Play Console | P0 |
| C12 | Consent of people in videos and a takedown route | Store compliance | Upload confirms the other players agreed; a non-user can request removal | P1 |
| D5 | Backup and restore procedure | Backend and infrastructure | Written, and rehearsed once, for the database and for stored media | P1 |
| D6 | Isolate the scheduled sweeps | Backend and infrastructure | Each sweep has its own error handling and stays within platform limits | P1 |
| D9 | Per-user quotas and rate limits | Backend and infrastructure | Limits on uploads, storage, posts, game cards and invites that deleting cannot reset | P1 |
| D10 | Clean up abandoned uploads and stuck deletes | Backend and infrastructure | A sweeper removes stale uploading and deleting videos together with their files | P1 |
| D12 | Add the missing database indexes | Backend and infrastructure | Sweepers use status indexes; the profile feed and unread counts no longer scan | P1 |
| E6 | Multipart upload for large artifacts | Media service | Playback files above 100 MB upload successfully | P1 |
| E7 | Restrict FFmpeg input formats and protocols | Media service | Only real MP4 and MOV files are accepted; no network or playlist inputs | P1 |
| F3 | Reliable large uploads from the phone | Mobile production features | An upload survives backgrounding and screen lock, retries on network loss, and resumes | P0 |
| F4 | Fix report polling and expired video links | Mobile production features | The report updates after a retry or player selection; video still plays after an hour | P1 |

## S5: Mobile production features (2 weeks)

**Goal:** The app behaves like a shipped product.

**Exit check:** Push notifications, deep links and over-the-air updates work on both platforms; a full match has been processed and costed; the launch decision on analysis quality is recorded.

| ID | Story | Epic | Done when | Priority |
|---|---|---|---|---|
| F5 | Deep links | Mobile production features | Shared posts and partner invitations open in the app on both platforms | P1 |
| F6 | Push notifications | Mobile production features | Messages, requests and finished analyses notify the user; the server stores device tokens | P1 |
| F7 | Over-the-air updates and a minimum-version check | Mobile production features | EAS Update configured; old versions are prompted to update | P1 |
| F8 | Paginated lists | Mobile production features | Feed, comments, venues and followers use virtualised lists with cursors | P1 |
| F9 | Clear cached data on sign-out | Mobile production features | No media or upload records from the previous account remain on the device | P1 |
| F10 | Fix double-submit races | Mobile production features | Fast taps cannot create duplicate drafts or send a report twice | P1 |
| F11 | Localisation and right-to-left fixes | Mobile production features | No hardcoded strings; layouts are correct in Hebrew and in English | P1 |
| E10 | Process a real full match end to end | Media service | Time and cost measured and recorded | P1 |
| B5 | Validate the analysis on real footage | Device proof | At least 20 real clips and 2 full matches reviewed by a coach; decision recorded to launch as beta or to hold | P0 |
| C14 | iOS privacy manifest | Store compliance | Required-reason entries set in app.json; a TestFlight upload raises no warning | P0 |
| C15 | Android permissions and 16 KB page support | Store compliance | No broad media permissions in the manifest; every native library passes the 16 KB check | P0 |
| H3 | Monitoring and alerts | Release | Alerts on error rate, queue backlog and failed jobs reach a person | P1 |

## S6: Release (2 to 3 weeks)

**Goal:** Approved in both stores.

**Exit check:** Two weeks of internal testing done with no open P0 bug; store forms complete; both reviews passed.

| ID | Story | Epic | Done when | Priority |
|---|---|---|---|---|
| C13 | Complete the store forms | Store compliance | Apple privacy label, age rating, export compliance and trader status; Play data safety form | P0 |
| H1 | Store listings | Release | Icons, screenshots, descriptions and a support contact in Hebrew and English | P0 |
| H4 | Support and moderation process | Release | Named owner, a response-time target, and an escalation path for reports | P0 |
| H2 | Internal testing round | Release | TestFlight and Play internal track with real users for at least two weeks | P0 |
| H5 | Submit for review | Release | Approved in both stores | P0 |

Notes:

- Store review times are outside the team's control; plan for at least one rejection round.
- From 1 February 2027 Google Play blocks updates without 16 KB page support (C15).

## BL: After launch (Backlog)

**Goal:** Improvements that do not block the first release.

**Exit check:** Prioritised again after launch.

| ID | Story | Epic | Done when | Priority |
|---|---|---|---|---|
| D13 | Purge old rows on a schedule | Backend and infrastructure | Expired sessions, tokens, job history and tombstones are removed | P2 |
| D14 | Security headers and error handling | Backend and infrastructure | CSP and HSTS set; malformed input returns 400, not 500 | P2 |
| E11 | Support more than one media-service instance | Media service | Job state is not held in one process; two instances run safely | P2 |
| E12 | GPU option for detection | Media service | The detector can run on a GPU; speed and cost compared with CPU | P2 |
| F12 | Bring web-only features to the app | Mobile production features | Level questionnaire, e-mail change, court marking, points editor and posting from an analysis, as decided | P2 |
| F13 | Replace chat polling with real-time delivery | Mobile production features | Messages arrive over a WebSocket | P2 |
| F14 | Accessibility pass | Mobile production features | Touch targets, labels and contrast meet platform guidance | P2 |
| G3 | Split oversized screens and remove duplicate upload code | Code structure | One upload module; no screen file over the agreed size | P2 |
| G4 | Tests for mobile screens and the media job flow | Code structure | Core flows are covered beyond the session client | P2 |

## Stories by epic

### A. Accounts and ownership

- [ ] **A1** Register a company D-U-N-S number (S0, P0)
- [ ] **A2** Enrol in the Apple Developer Program as an organisation (S0, P0)
- [ ] **A3** Create a Google Play organisation account (S0, P0)
- [ ] **A4** Decide the final app name, bundle ID, Android package, URL scheme and domain (S0, P0)
- [ ] **A7** Make one branch the default and protect it (S0, P1)
- [ ] **A5** Move Cloudflare, EAS, Resend and Google API keys to company accounts (S1, P0)
- [ ] **A6** Set up a custom domain for the API and website (S1, P0)

### B. Device proof

- [ ] **B1** Replace cookie scraping with token authentication (S1, P0)
- [ ] **B2** Make the server address configurable per build (S1, P0)
- [ ] **B3** Produce iOS and Android development builds (S1, P0)
- [ ] **B4** Run a device test pass of every screen (S2, P0)
- [ ] **B5** Validate the analysis on real footage (S5, P0)

### C. Store compliance

- [ ] **C1** Admin moderation API (S3, P0)
- [ ] **C3** Replace username-based admin with a role (S3, P0)
- [ ] **C4** Filter objectionable content on posting (S3, P0)
- [ ] **C5** Rewrite account deletion as a background job (S3, P0)
- [ ] **C6** In-app account deletion screen (S3, P0)
- [ ] **C7** Public web page for account deletion (S3, P0)
- [ ] **C8** Raise the minimum age to 13 with a neutral age screen (S3, P0)
- [ ] **C10** Consent at sign-up (S3, P0)
- [ ] **C2** Admin moderation screen (S4, P0)
- [ ] **C9** Final terms, privacy policy and community rules (S4, P0)
- [ ] **C11** Child safety standards page and contact (S4, P0)
- [ ] **C12** Consent of people in videos and a takedown route (S4, P1)
- [ ] **C14** iOS privacy manifest (S5, P0)
- [ ] **C15** Android permissions and 16 KB page support (S5, P0)
- [ ] **C13** Complete the store forms (S6, P0)

### D. Backend and infrastructure

- [ ] **D1** Move to the Workers Paid plan (S1, P0)
- [ ] **D2** Create a staging environment (S1, P0)
- [ ] **D3** Set up a CI pipeline (S1, P1)
- [ ] **D4** Deploy pipeline that runs migrations first (S2, P1)
- [ ] **D7** Fix job retry logic (S3, P1)
- [ ] **D8** Send queue batches in chunks of 100 (S3, P1)
- [ ] **D11** Enforce request body size without Content-Length (S3, P1)
- [ ] **D5** Backup and restore procedure (S4, P1)
- [ ] **D6** Isolate the scheduled sweeps (S4, P1)
- [ ] **D9** Per-user quotas and rate limits (S4, P1)
- [ ] **D10** Clean up abandoned uploads and stuck deletes (S4, P1)
- [ ] **D12** Add the missing database indexes (S4, P1)
- [ ] **D13** Purge old rows on a schedule (BL, P2)
- [ ] **D14** Security headers and error handling (BL, P2)

### E. Media service

- [ ] **E1** Choose and set up hosting for the media service (S1, P0)
- [ ] **E2** Build the Docker image and fix the work-directory paths (S1, P0)
- [ ] **E3** Send heartbeats during download and normalise (S2, P0)
- [ ] **E4** Bound memory in the camera stage (S2, P0)
- [ ] **E5** Add timeouts and cancellation to every FFmpeg call (S2, P1)
- [ ] **E8** Clean up the work directory (S2, P1)
- [ ] **E9** Pin dependencies and add a health check (S2, P1)
- [ ] **E6** Multipart upload for large artifacts (S4, P1)
- [ ] **E7** Restrict FFmpeg input formats and protocols (S4, P1)
- [ ] **E10** Process a real full match end to end (S5, P1)
- [ ] **E11** Support more than one media-service instance (BL, P2)
- [ ] **E12** GPU option for detection (BL, P2)

### F. Mobile production features

- [ ] **F1** Password recovery in the app (S2, P0)
- [ ] **F2** Crash reporting and an error boundary (S2, P0)
- [ ] **F3** Reliable large uploads from the phone (S4, P0)
- [ ] **F4** Fix report polling and expired video links (S4, P1)
- [ ] **F5** Deep links (S5, P1)
- [ ] **F6** Push notifications (S5, P1)
- [ ] **F7** Over-the-air updates and a minimum-version check (S5, P1)
- [ ] **F8** Paginated lists (S5, P1)
- [ ] **F9** Clear cached data on sign-out (S5, P1)
- [ ] **F10** Fix double-submit races (S5, P1)
- [ ] **F11** Localisation and right-to-left fixes (S5, P1)
- [ ] **F12** Bring web-only features to the app (BL, P2)
- [ ] **F13** Replace chat polling with real-time delivery (BL, P2)
- [ ] **F14** Accessibility pass (BL, P2)

### G. Code structure

- [ ] **G2** Add lint configuration (S1, P1)
- [ ] **G1** Move shared code into its own package (S2, P1)
- [ ] **G3** Split oversized screens and remove duplicate upload code (BL, P2)
- [ ] **G4** Tests for mobile screens and the media job flow (BL, P2)

### H. Release

- [ ] **H3** Monitoring and alerts (S5, P1)
- [ ] **H1** Store listings (S6, P0)
- [ ] **H4** Support and moderation process (S6, P0)
- [ ] **H2** Internal testing round (S6, P0)
- [ ] **H5** Submit for review (S6, P0)

## Dependencies that set the order

- A1 comes before A2 and A3; both come before H2 and H5. Allow two to four weeks.
- A4 comes before B3: the bundle ID and package name cannot change after the first store upload.
- D1 comes before E1 if Cloudflare Containers is chosen as the host.
- D2 comes before B2 and B4: device testing must not write to production data.
- B1 comes before B4: sign-in on a phone is unproven with the current cookie approach.
- E1 and E2 come before E3, E4 and E10.
- C1 and C3 come before C2; C5 comes before C6 and C7.
- C9 comes before C10 going live and before C13.
- G1 is easier before the F stories than after them.
- B5 needs footage collected from S0 onwards.
