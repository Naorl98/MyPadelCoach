# Research IV / 03 — Replay capture systems and padel analysis products

Date: 2026-12-03. Scope: public documentation only (vendor sites, help centres, app-store listings, trade press, blogs). Nothing was uploaded to or tested on any outside product. No private clip left the machine.

Reading note: pages were read through a fetch tool that summarises each page, so quoted phrases are as relayed by that tool. Re-open the source before quoting any of them externally. Evidence grades used below:

- **B** — first-party documentation that states its own limits or concrete numbers.
- **C** — first-party marketing or store listing with no limits or figures.
- **D** — third party restating vendor claims (trade press, partner blogs, aggregators).
- **L** — our own local measurement from the earlier research documents.

No grade A (independent accuracy test) exists for any product in this document. I found none.

## 0. What the earlier documents established, and what this adds

Already established (not repeated here):

- `RallyAlley-Research.md`: the user's clips are about 31 s, 910×512 landscape or 512×682 vertical, 30 fps with audio (L). The clip should be modelled as an unknown rolling window around a press, not as "one point". PUSHIT documents configurable pre/post durations and SmartCrop. No button timestamp or crop coordinates can be assumed in the MP4.
- `RallyAlley-Experimental-Deep-Dive.md`: audio-onset clustering alone cannot separate play from pauses on these clips; three decisions must be kept apart (is there an event, is it on our court, is the gap play).
- `RallyAlley-Research-III.md`: the vertical `_ai` file is a horizontally moving crop (scale about 1.333, about 42% of source width) over a fixed camera (L). A six-row table summarised Padel Vision, Padelapu, OrcaEye, Coda Padel, Bandeja AI and PUSHIT/SEND-IT at one line each.

What this document adds:

1. Actual documented clip windows from several vendors, including one (VISU) that documents the buffer mechanics in detail and a 25 s + 5 s split that matches the observed 30 s length.
2. Trigger types other than a wall button (app tap, watch, hand gesture, court screen), which change what the clip tail looks like.
3. The overlay inventory PUSHIT documents (score, set, court name, logos), and where it sits in frame.
4. Per-product capture constraints, manual steps, processing time, pricing and stated limits, at help-centre depth instead of landing-page depth.
5. How each product presents uncertainty and failure, and what that implies for an "upload → automatic analysis → report" flow.
6. An explicit list of products named in the brief for which no padel product or no documentation was found.

## 1. Club replay capture systems

### 1.1 PUSHIT Replays (first-party marketing, grade C; some concrete numbers)

| Topic | What is documented | Not documented |
|---|---|---|
| Trigger | Physical button on the court post, a tap in the PUSHIT app, or a "PUSHIT Watch" smartwatch press [1]. | Whether the clip records which trigger was used. |
| Window | "Configurable window before and after the press"; "10 s before, 5 s after is the typical padel sweet spot"; typical clip 15–30 s [1]. The pickleball page gives 8–10 s before and 3–5 s after [3]. | The setting at any given club. The user's 31 s clips are longer than the "typical" 15 s, so the club has configured a longer window. |
| Camera | "1–2 PUSHIT cameras per padel court" in one section and "one camera per court" in the FAQ of the same page (the page contradicts itself). Top centre of the court structure, highest point of the enclosure, "typically 5–6 m", panoramic wide-angle lens, positioned to minimise glass glare [1]. The home page also says the system "connects to any camera" [2]. | Resolution, frame rate, codec, bitrate. Higher plans add "multiple fixed camera angles" and "unlimited mobile camera angles" [2], so a clip is not guaranteed to come from the standard behind-court view. |
| Vertical "AI" export | "AI SmartCrop" tracks the ball and reframes the horizontal footage to "vertical 9:16", "keeping the ball centred throughout" [1]. Pickleball wording: keeps "the ball and the winning player in frame" [3]. | Crop coordinates, output resolution, smoothing. Our local file is 512×682, which is 3:4, not 9:16 (L). The claim and the observed file disagree. |
| Overlays | Default: score (games won), set number, court name, club logo in a top corner, optional sponsor logo at the bottom [1]. Plans list "logo overlay", "embedded scoreboard", "sponsor logo" [2]. | Whether an un-overlaid original can be downloaded. |
| Delivery | Clip appears "within seconds" in the app / "PUSHITV"; players can "watch, edit and share" [2]. App release notes mention a "Pro Video Editor", "Quick Filters", "AI Stats & Templates" that add overlays to videos, and "Another Angle" (an extra angle filmed with the phone) [4]. | Storage period, download format. |
| File naming | Nothing. The `<id>_original` / `<id>_ai` pattern is known only from our own files (L). | — |
| Metadata, audio, button timestamp | Nothing on any page. | All of it. |
| Pricing | Per court per month: Basic from €89, Classic from €99 (adds SmartCrop, logo overlay, scoreboard), Pro from €199 [2]. | — |

Three consequences that the earlier documents did not draw:

- **The file may have been edited by the player after capture.** The PUSHIT app documents an editor, filters, templates and stat overlays [4]. A PUSHIT-origin file can therefore be trimmed, filtered or carry graphics that the camera pipeline did not add.
- **The overlay inventory is known in advance.** Logos sit in a top corner and at the bottom; a scoreboard may be embedded. This matches the earlier decision to drop the bottom 17% from feature matching (L) and adds the top corners. An embedded scoreboard is a possible weak score cue, but its presence is plan-dependent.
- **If the vendor's claim is true, the crop centre follows the ball.** That would make the crop path a weak ball-position prior. It is a marketing claim, it conflicts in wording between two PUSHIT pages, and it has not been tested by us. Treat as a hypothesis to measure, not an input.

### 1.2 Other systems that actually exist

| System | Trigger | Documented clip window | Camera position | Output / reframing | Grade |
|---|---|---|---|---|---|
| **VISU Replay** [5][6][7] | Physical button at the court door, or app tap | **30 s: 25 s before the press, 5 s after.** Rolling buffer of "the last few minutes"; older footage overwritten. Press is stored server-side "with its exact timestamp"; the clip is cut anchored to it. A second press within "roughly a dozen seconds" is absorbed; presses a minute apart make two clips. | One camera centred on the back structure above the glass, 4–5 m (product page); blog recommends about 3 m for clips and 4 m+ for analysis. Optional second camera at the far end. | Clip filed under the court, not the person; no login. Club name and logo travel with shares. No vertical export documented. | B |
| **SEND-IT Replays** [8] | Button on court | Not stated | Not stated | "HD quality" claimed; download and share; clips browsable by club, court, date and time; replays kept 14 days. No vertical or AI export mentioned. | C |
| **Wingfield** (padel, tennis, pickleball) [9][10] | "Save" on the court-side screen | "A 60-second clip"; direction relative to the tap not stated. "Video Challenge" replays the last 2 minutes on the screen. | AI Pro: dual tracking camera and screen at net height beside the court plus a camera behind the baseline (per search summary of the product page, not opened directly). | Clips downloaded via QR; AI highlights and stats only on AI Pro courts; scores entered manually by players. The help article itself never mentions padel. | B for the 60 s figure, C otherwise |
| **PlaySight SmartCourt** [11][12] | "TagMe … single button tap"; recording started by booking sync or QR | Not stated | Not stated; product range includes fixed, 4K/8K, PTZ and portable units, "multi-angle" | AI highlights of "long rallies, spectacular saves, and winning shots" (trade press repeating the vendor); broadcast at 1080p/60. Integrates with Playtomic per a partner blog (search summary). | C / D |
| **Clutch** (padel-specific) [13][14][15] | QR scan starts a match recording; players can "save individual points from the court". A partner blog says raising both arms flags the last rally. | Not stated | "Standard back-fence mount"; 4K camera with onboard microphone and processing; **"the camera pans to follow the rally"** | Automatic highlight clips classified by type; stats; highlights shown ready in about 4–7 min in a mock-up. $129–179 per court per month. | C / D |
| **MATCHi TV + SportAI** [16] | Recording scheduled from the booking in the app (search summary of a help article that returned 403) | No button clip documented | "A single camera" | Post-match AI highlight reel "within minutes"; one informal vendor-run trial at one club | C |
| **Padelytics** (SportAI-linked) [17] | QR scan next to the court, enter session duration | No button clip | Court camera, unspecified | Stats, heatmaps, AI highlights "minutes after your match ends" | C |
| **aiball** [18] | Gesture: stand on the T, raise arms in a V and say "Ok Aiball" | Not stated | "Cameras set up on the court" | Summary video, shot type, speed, tips | C |
| **Eyes On Padel** [19] | "On court instant replay" via a totem; trigger not described | Not stated | 4K dome camera; Pro tier uses five cameras | Automatic highlights, line calling, shot analysis claimed | C |
| **HiPadel Play** [20] | Remote-control app; "tag important moments" with a "GiveMe5 Sensor" | Not stated | Not stated | Clips downloadable; listing last updated 2022 | C |
| **PadelClippy** (phone app, not a club system) [21] | Apple Watch tap or raised open palm | "Save the last 30 seconds"; buffer adjustable 15–60 s | Player's phone on the fence | Vertical 9:16 export; "Match Recap" joins the day's clips into one reel; 720p with watermark on the free tier | C |
| **Sporfie** (phone app) [22] | Tap in the app | "The last seconds of play" | Not stated | Not stated | C |
| **PodPlay** [23] | Kiosk button or "Play Button at the baseline" | 25 s by default, adjustable up to 45 s; split not stated | Not stated | Emailed to all attendees. The page reads as pickleball; padel is not confirmed. Included only as a window-length data point. | B (not padel) |

Named in the brief but **not found as described**:

- "Padel Replay" and "Replay Sports" as distinct products: no such vendor surfaced. The generic phrase maps to the systems above.
- Playtomic: no camera product of its own found. Clutch states a Playtomic integration [13]; PlaySight's is reported by a partner blog.
- Spiideo Play, Veo, Padeltech, RacketPal: no padel-specific documentation surfaced in search. I did not open those vendors' own sites, so absence is not proven.
- Baseline Vision: documented product is tennis (net-post device). The only padel mention found was a general claim in a news article that I saw in a search summary and did not open.
- Zenniz: tennis. SwingVision: tennis and pickleball; trade press reports padel only as a roadmap item. Neither is a padel product today as far as this search shows.
- PadelPlay: described by a third-party market page as a racket-mounted sensor, not video [24]. Unverified.

### 1.3 What a generic analyser may and may not assume about a "replay" file

May assume (supported by at least two vendors' documentation):

1. **It is a slice of a rolling buffer, cut around a trigger.** VISU documents this mechanism explicitly [6]; PUSHIT, PodPlay, PadelClippy and Wingfield describe the same behaviour.
2. **Most of the window precedes the trigger.** Documented splits: 25+5 (VISU), 10+5 typical and configurable (PUSHIT), 8–10 + 3–5 (PUSHIT pickleball), "last 30 s" (PadelClippy). The interesting play is therefore usually in the first two thirds to five sixths of the file, and it usually ends before the file does.
3. **There is usually a short post-trigger tail** of about 3–5 s, documented as "the reaction".
4. **Total length is a venue setting**, seen from about 15 s to 60 s. Length does not identify the vendor.
5. **The standard view is one fixed wide camera, centred, high behind one back wall** (3–6 m across vendors). Height varies enough to change what is visible: lower mounts lose less depth but occlude more; higher mounts flatten lobs [7].

May not assume:

1. **A fixed pre/post split.** It is configurable, and no file-level field documents it.
2. **A button timestamp in the file.** VISU says the timestamp is registered on its server; no vendor documents writing it into the MP4. "End minus 5 s" is a prior, not a fact.
3. **That the press happened right after the point.** VISU itself says walking to the button is fine and that a press mid-rally pushes the end of the play into the tail or outside the clip [6]. So the rally may be cut at the start (long rally, late press) or at the end (early press).
4. **A walk-to-button tail.** Triggers also include app taps, watches, court screens and gestures (arms raised, open palm, arms in a V). With gesture triggers the tail shows a gesture, which must not be read as a stroke or celebration-based outcome cue. With a watch or app tap nobody walks anywhere.
5. **That the presser is a player on the court, or which player.** VISU states the press carries no identity.
6. **Exactly one point.** A 25–30 s pre-roll at amateur level can hold the end of one point, a pause, a serve and a second point. Earlier local evidence agrees (L).
7. **A static camera.** Clutch documents a camera that pans to follow the rally; PlaySight sells PTZ units; PUSHIT sells extra and phone angles.
8. **An unedited file.** Vertical exports are moving crops (PUSHIT, Padel Vision, OrcaEye, PadelClippy all produce ball-following or reframed 9:16). In-app editors, filters, slow motion, logos, sponsor bands and scoreboards may be baked in. Recap reels concatenate several clips with hard cuts.
9. **Uniqueness.** Two presses a short time apart produce overlapping clips, and the same clip exists as original and vertical versions. Deduplicate by audio before counting anything (L supports this).
10. **A given resolution, aspect ratio or audio track.** No vendor documents delivery resolution. One claims "HD"; our files are 910×512 and 3:4 (L). Clutch documents an onboard microphone; nobody else mentions audio at all.

## 2. Padel analysis products

Vendor claims and independent evidence are kept apart: **every measurement claim below is a vendor claim.** The only independent material found was promotional (a vendor-run single-match trial [16], a partner blog [15]) and one quoted user remark on OrcaEye's own site about a missed short point [29].

| Product | Capture constraints (documented) | Claims to measure | Manual steps | Processing | Price / platform | Stated limitations |
|---|---|---|---|---|---|---|
| **Padel Vision** (PadelRadar) [25][26][27][28] | Phone is enough. Centred behind one back wall, outside the glass, lens flat on the glass. From about 2 m; 3–4 m ideal; eye-level tripod "works, but gives the least accurate numbers". Landscape, 1080p/30. Both baselines, both side walls, net and all four players in frame. MP4/MOV, up to 4 GB and 120 min. Audio improves contact counting. | Four players tracked and re-identified after side changes; ball; automatic line detection to metres; rally start/end; contacts from picture and sound; shot type from posture; distance, heatmap, average ball speed. | None documented beyond optional trim at upload. Players are "labelled by position, not by name". | "A short clip is done in a few minutes; a full match takes roughly as long as the video." | Web. Free upload and "video check"; credits €1.50–2.99 per 30 min. Labelled beta. API offered. | Far-side ball "only a few pixels wide"; speed "not measured for every shot there", with the number of measurements shown; player estimated from movement when the ball is not visible; "no referee for single balls". No accuracy figures. |
| **Padelapu** [30][31][32] | Whole court for the whole match, **both back walls**, fixed camera above and behind; guide says about 4 m "not lower". ≥30 fps, MP4/MOV, up to 10 GB and 3 h. No score or app overlays. Do not send via WhatsApp or Google Photos. | Hits and hit type, rallies, net/back position, heatmaps, top-down replay. | User types player names and score. Points, winners and errors come from the user's tagging; on Pro the AI proposes hits to accept, correct or remove. | Not stated; notification when done. | Web app. Free account; Pro €0 in beta; free analysis of the first 15 min, 4 per month. | "Does not decide who won a point", no winners/errors/aces, no line calls, not live. Poor input "may give poor results or none". No face recognition. |
| **OrcaEye Rally Cutter** [29][33][34][35][36][37][38] | One fixed camera, whole court, 720p or better, up to 2.5 h, "a match, not a training session". Landscape. | Rally start and end; suggested highlights; beta stats: shots, ball speed, distance, time at net, bounce locations, positions. | Upload. Optional: review rallies one by one, say who won each, fix cuts (split, join, add, drag edges). | About 30 min for a 90-min match. Browser makes a 720p copy; the original never leaves the computer. | Desktop Chrome/Edge only. Free 1 h/month; paid from €9/month. | "Stats are experimental … some shots are missed and players can get mixed up." Named failure states: court not found, camera moving, lens too wide (fisheye), no rallies found. Replays, close-ups and moving-camera sections are skipped. |
| **Coda Padel** [39] | Behind the back glass, raised, landscape, tripod or clamp, whole match in one go. 4K/60 recommended; 1080p accepted with weaker technique output. | One player's strokes: contact height and side, arm extension, preparation, finish, recovery, forward movement. | Match: "tap your own card once". Training: tap yourself in three pictures and mark court corners. Confirm strokes flagged "Unsure". | "A full match takes a few hours." | Web, invitation-only beta, free for now. PDF report. | Your strokes only. Far-end technique numbers limited. Shot names "are suggestions". Point analysis and heat map "coming soon". |
| **Bandeja AI** [40] | 30–40 min recording, "follow camera mount instructions". Position and height not shown on the page. | Position and shot patterns, personal and team metrics; headline "90% accuracy" with no definition. | Record in app, mount camera. Optional paid human coach review. | 1–2 h. | iOS app and browser. Pricing not visible. | None stated. |
| **Clutch** [13][14] | Club-installed Clutch camera only. | Winners, unforced errors, shot placement and speed, coverage, rally length, serve points won, net/back time, a composite "Clutch Score". | QR scan to start. | Highlights about 4–7 min (mock-up). | iOS app; player IAP from $1.99 per recording; club $129–179 per court per month. | "Highly accurate" with no figures. Needs power and internet at the court. |
| **SportAI / Padelytics / MATCHi TV** [16][17] | Club camera. | Distance, speed, heatmaps, defend/attack/transition time, shot stats, highlights, play-style label. | QR scan and session length, or booking opt-in. | "Minutes". | Apps and web; no public price. | None stated. |
| **SPASH Match Analyzer** [41] | "A simple match video", no sensors. | About 20 statistics on positioning, tactics, technique (for example time in no man's land, net approaches, lob accuracy). | None described. | "Minutes after the match." | Club-facing; no price. | None stated. Promotional article. |
| **aiball** [18] | Club cameras. | Hit type, speed, coverage, "accuracy", tips, level system. | Gesture to mark highlights. | Not stated. | iOS; listed free. | None stated. |

Store listings also show a group of phone-only "AI padel coach" apps (Padel AI, PadelRadar, Padel Coach, PadelShot AI, Padlo). I saw them only as search results, none had enough ratings to display, and I did not open them. They are not evaluated here.

Patterns across the nine products:

- **Every upload-based product requires a fixed camera with the whole court in frame.** Three name the back walls or baselines explicitly. None documents support for a moving crop, a partial court, or a clip of tens of seconds. Padel Vision is the only one that mentions short clips at all, and only for processing time.
- **Nobody upload-based claims to know who won a point.** Padelapu and OrcaEye hand that to the user; Padel Vision disclaims refereeing. Only the installed-camera vendors (Clutch, Eyes On, aiball) claim winners and errors, with no evidence.
- **Ball speed is the first metric to be hedged** (Padel Vision far side; OrcaEye "rough").
- **Identity is solved by not solving it:** position labels (Padel Vision), typed names (Padelapu), one tap on your own card (Coda), booking or QR linkage (club systems).

## 3. What these products show the user

**Report structure.** The documented reports converge on four layers:

1. An overview with a handful of key numbers and "top moments" that play on click (OrcaEye: "longest points and fastest shots") [35].
2. Per-player counts: contacts, shot types, distance, time at net (Padel Vision, OrcaEye, Clutch).
3. A spatial view: heatmap or top-down replay (Padel Vision, Padelapu, Padelytics).
4. A rally list where each rally is a card tied to video, filterable to whole match, set, one rally, one team or one player (Padel Vision "rally card"; OrcaEye filters) [26][35].

Coda is the exception: a PDF organised by technique, each with checkpoints expressed as a percentage plus the count, for example "96% of 23" [39].

**Highlight selection.** Documented criteria are thin. OrcaEye suggests highlights that the user accepts or dismisses, and separately surfaces longest points and fastest shots [36]. PlaySight names long rallies, saves and winning shots (trade press) [12]. Clutch classifies by shot type [13]. Nobody publishes a scoring rule. The safe reading is that length and speed are the only criteria anyone has been willing to write down.

**Presentation of uncertainty.** Five distinct, copyable patterns were found:

| Pattern | Who | Wording |
|---|---|---|
| Show the sample size next to the value | Padel Vision, Coda | "shows how many measurements a value comes from"; "96% of 23" |
| Refuse to show a value below a minimum count | Coda | Radar only after eight readings; three per technique; hatched bars when fewer |
| Say "not measured" instead of estimating | Coda | "not measured" rather than a guess; far half "approximate" |
| Label a whole class of numbers as weak, with a report button | OrcaEye | "Experimental" label, numbers marked "rough", click to describe what looks wrong |
| Explain exclusions as normal, not as errors | OrcaEye | "We skipped 12 min of this video" — replays, close-ups, moving camera |

Two more behaviours matter for flow design. Padel Vision offers a free "video check" before any paid analysis [25]. OrcaEye distinguishes four named reasons for failing to find rallies and gives each its own message [34].

**UX lessons for "upload → automatic analysis → report" with at most "this is me / this is my partner":**

1. **One tap for identity is the market norm and is enough.** Coda's "tap your own card once" is the closest precedent. Position labels are the fallback when the user does not tap. Do not ask for names.
2. **Never ask for court marking in the match flow.** Only Coda asks for corners, and only in training mode. Padel Vision and OrcaEye detect the court or fail with a reason.
3. **Fail with a named reason, early.** A pre-analysis check that returns "court not fully visible", "camera or crop is moving", "too short to judge" is established practice and costs the user nothing.
4. **Treat skipped or unanalysable spans as a normal line in the report.** For a 30 s replay clip this is the common case, not the exception.
5. **Attach a count or coverage to every number, and suppress numbers under a floor.** With one clip, most metrics will be under any reasonable floor; the report should then describe what was seen instead of scoring it.
6. **Do not present outcome.** No upload-based competitor claims who won the point. Scoring stays optional and user-entered, as in Padelapu and OrcaEye.
7. **Make "where it ended" one tap away.** OrcaEye's "start at the point's end" is the right primitive for a replay clip, where the reason for the press is near the end of the play.
8. **Keep correction optional and after the report.** OrcaEye and Padelapu put review behind the automatic result; none blocks the result on it.

## 4. Comparison and design implications

| Product | Capture constraints | Manual steps | Outputs | Evidence quality |
|---|---|---|---|---|
| PUSHIT | Club camera, high centre; window configurable | Press | Landscape clip, ball-following vertical, overlays | C (numbers for window only); L contradicts the 9:16 claim |
| VISU Replay | One camera above back glass, 4–5 m | Press | 30 s clip (25+5) | B for mechanics; nothing on file format |
| SEND-IT | Unstated | Press | "HD" clip, 14-day retention | C |
| Wingfield | Net-height unit plus baseline camera | Tap "Save"; manual score | 60 s clip; AI highlights and stats on AI Pro | B/C |
| PlaySight | Varied, incl. PTZ | Tap / QR | Highlights, stats, stream | C/D |
| Clutch | Panning 4K back-fence camera | QR, optional gesture | Highlights, stats, composite score | C/D |
| Padel Vision | Fixed, centred, ≥2 m, whole court, landscape | None (optional trim) | Rallies, contacts, shot types, distance, heatmap, speed | B (explicit limits, no accuracy figures) |
| Padelapu | Fixed, about 4 m, both back walls | Names, score, tagging of outcomes | Hits, rallies, positions, heatmaps | B (explicit non-claims) |
| OrcaEye | Fixed, whole court, ≥720p, match only | Optional review and scoring | Rally cuts, highlights, experimental stats | B (named failure modes, "experimental") |
| Coda Padel | Raised behind glass, 4K/60 preferred | One tap on self; confirm unsure strokes | Technique PDF for one player | B (explicit thresholds) |
| Bandeja AI | 30–40 min, mount per instructions | Record in app | Analytics, clips, AI advice | C (undefined "90%") |
| SportAI / Padelytics / SPASH / aiball / Eyes On | Club cameras | QR or none | Stats, highlights | C |

### Copy

1. Coda's evidence display: count beside every value, minimum-count floors, "not measured".
2. OrcaEye's named failure reasons and its "we skipped N" line.
3. Padel Vision's free pre-check and its position-based labels when identity is unknown.
4. One-tap identity, extended by one more tap for the partner. No names, no court corners.
5. Ball-following vertical exports are industry-standard, so detect "moving crop over fixed camera" as a first-class input mode (already supported by our own measurement in Research III).
6. Deduplicate uploads by audio fingerprint before analysis, because overlapping presses and original/vertical pairs are a documented by-product of how these systems work.

### Avoid

1. Cutting or interpreting the clip by position in the file (for example "the point is the last 10 s"). The split is configurable and unrecorded.
2. Any use of the file end or a tail gesture as a point-outcome signal.
3. Winner, error and score claims. Only installed-camera vendors make them, without evidence.
4. A single headline accuracy number (Bandeja's "90%") or a composite score (Clutch Score). Neither is defined by its vendor.
5. Ball speed as a default metric. The two vendors that document it also hedge it.
6. Blocking the report on a review step.
7. Reading baked-in overlays as scene content. Mask top corners and the bottom band; treat an embedded scoreboard as untrusted.

### Capture conditions to state as unsupported (or "limited")

Unsupported:

- Hand-held or panning cameras, including club cameras that follow the rally (Clutch-style) and PTZ.
- Side-on, net-bench or corner views; ground-level views through the glass (below about 2 m).
- Extreme fisheye footage.
- Edited files: recap reels with cuts, slow motion, filters, picture-in-picture, replays or close-ups inside the clip.
- Training drills and feeding (every rally-based competitor excludes them).
- Screen recordings and files re-compressed by messaging apps (state as "may fail").
- Phone-native portrait recordings that never contained the whole court.

Limited, with reduced output and an explicit label:

- Vendor vertical exports (moving crop): positions only while the player is inside the crop; no claims about off-crop players.
- Clips where the near baseline or a side wall is out of frame: no metric distances for the affected side.
- Sub-HD files (our real inputs are 910×512): no ball-dependent metrics on the far side.
- Clips with a rally cut at either end: describe the visible part, flag the truncation.
- Clips with no audio: lower confidence in contact timing.

Never offered regardless of capture: score, who won the point, in/out calls, stroke legality.

## 5. What could not be accessed or is marketing-only

- MATCHi help-centre article on recording: HTTP 403. Known only through a search summary.
- MATCHi TV 2025 brochure (PDF hosted by a magazine): image-only, no extractable text.
- GameTraq / GameCam FAQ and product pages: HTTP 404. Mentioned in search summaries as a net-post "slam button"; not verified, so left out of the tables.
- Google Play listing for SEND-IT: page returned without content. Google Play listing for PUSHIT: not found at the id tried.
- Padel Vision interactive demo: only step 1 of 4 was readable, so the report layout is taken from the stats page, not from the demo.
- Bandeja AI FAQ answers and pricing: collapsed or not rendered.
- Clutch "AI methodology" page and the CEO podcast: not opened.
- Wingfield AI Pro and Cam+ product pages, Baseline Vision news article, SwingVision funding coverage: seen as search summaries only.
- Spiideo Play, Veo, Padeltech, RacketPal: vendor sites not opened; nothing padel-specific surfaced in search.
- Reddit and forum threads: three searches returned none. There is no user-side evidence in this document.
- App-store reviews: only Clutch had any (three ratings); every other listing had too few to display.
- Entirely marketing-only (no stated limits, no figures): PlaySight, Clutch, Bandeja AI, Padelytics/SportAI, SPASH, aiball, Eyes On Padel, SEND-IT, HiPadel Play, and all PUSHIT performance claims.

## Sources

All accessed 2026-12-03.

1. https://pushitreplays.com/padel/ — first-party marketing page with FAQ
2. https://pushitreplays.com/ — first-party marketing page (plans, prices)
3. https://pushitreplays.com/pickleball/ — first-party marketing page
4. https://apps.apple.com/gd/app/pushit/id1441166868 — app listing (PUSHIT)
5. https://visu.network/products/visureplay/padel-camera/ — first-party product page with FAQ
6. https://visu.network/blog/how-the-replay-button-works/ — first-party doc (vendor blog, technical)
7. https://visu.network/blog/best-camera-angle-for-padel/ — first-party doc (vendor blog)
8. https://apps.apple.com/us/app/id6749706283 — app listing (SEND-IT Replays)
9. https://help.wingfield.io/en/player-start-guide — first-party help centre
10. https://www.wingfield.io/en/products/video-suite — first-party marketing page
11. https://playsight.com/our-sports/padel/ — first-party marketing page
12. https://thepadelweekly.com/playsight-redefines-racquet-sports-with-new-ai-driven-highlight-feature/ — trade press restating vendor announcement
13. https://www.clutchapp.io/ — first-party marketing page with FAQ and prices
14. https://apps.apple.com/app/id1607986804 — app listing (Clutch), includes three user reviews
15. https://www.padelbrowser.com/blog/clutch-ai-cameras-engagement-padel — partner blog (promotional third party)
16. https://sportai.com/news/bringing-ai-highlights-to-padel-courts — first-party article (vendor-run trial on MATCHi TV)
17. https://www.padelytics.ai/ — first-party marketing page
18. https://apps.apple.com/app/id6450213118 — app listing (aiball)
19. https://www.eyeson.sport/en/eyes-on-padel/ — first-party marketing page
20. https://apps.apple.com/pt/app/hipadel-play/id1584668716?l=en-GB — app listing (HiPadel Play)
21. https://apps.apple.com/app/padelclippy/id6747450482 — app listing (PadelClippy)
22. https://www.sporfie.com/marketing/sport/padel — first-party marketing page
23. https://docs.podplay.app/replays/overview-of-replays — first-party doc (not confirmed padel)
24. https://avaluev.github.io/padel-market-analysis/competitor-landscape.html — third-party market analysis, partly unsourced
25. https://padelvision.padelradar.io/en/padel-ai — first-party product page with Q&A
26. https://padelvision.padelradar.io/en/padel-stats — first-party product page
27. https://padelvision.padelradar.io/en/guide — first-party recording guide
28. https://padelvision.padelradar.io/en/highlights — first-party product page
29. https://orcaeye.ai/ — first-party product page (includes a quoted user remark)
30. https://padelapu.com/ — first-party product page
31. https://padelapu.com/faq/ — first-party FAQ
32. https://padelapu.com/guides/how-to-film-padel/ — first-party recording guide
33. https://orcaeye.ai/guides/how-to-film-a-padel-match — first-party recording guide
34. https://docs.orcaeye.ai/problems — first-party help centre
35. https://docs.orcaeye.ai/stats — first-party help centre
36. https://docs.orcaeye.ai/highlights — first-party help centre
37. https://docs.orcaeye.ai/review-and-score — first-party help centre
38. https://docs.orcaeye.ai/upload — first-party help centre
39. https://codapadel.com/ — first-party product page
40. https://www.bandeja.ai/ — first-party marketing page
41. https://spash.com/en/match-analyzer-ia-clubs-padel/ — first-party promotional article
42. https://padelvida.com/learn/howto-record-padel-match/ — independent blog (recording setup only; no product review)

Not accessible (listed for completeness, not used as evidence):

- https://matchiplayers.zendesk.com/hc/en-gb/articles/22353605865117-How-do-I-record-my-match — first-party help centre, HTTP 403
- https://padelmagazine.fr/wp-content/uploads/2026/01/MATCHi-TV-2025-GBP.pdf — vendor brochure, image-only PDF
- https://gamecam.squarespace.com/faq and https://gamecam.squarespace.com/gametraq — HTTP 404
- https://play.google.com/store/apps/details?id=com.sendItMobile — app listing, no content returned
- https://padelvision.padelradar.io/en/demo — interactive demo, only step 1 readable
