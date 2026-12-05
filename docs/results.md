# Results on the two sample clips

Both clips are private and git-ignored (`sample-videos/`). Nothing derived from them is committed.
Numbers were measured on the development laptop (CPU only), on 2026-11-27 unless a section says otherwise.
The file later grew to four clips; the newest section comes first.

> **Correction, 27 Nov 2026 — read this first.** The first manual annotation of the wide clip (kept
> below for the record, marked as superseded) was wrong, and the three findings built on it were
> never valid coaching feedback. The corrected timeline and the fix are in the next two sections.

## Held-out clip `VIDEO-2026-12-03-23-19-55.mp4` (4 Dec 2026)

A 24.8 s, 512×682 chat-app copy of a ball-following export. Nothing had been tuned on it. Run locally through the
pipeline (`run_local.py`) and the report builder (`web/scripts/auto-report.ts`); not uploaded through a browser, not
deployed. The frame review is the agent's, on frame sheets every 0.5 s.

What the clip shows: one rally from about 1.5 s (far-side serve) to about 12.5 s, then the players stand, talk and
one walks off. The sound track exists but is empty (peak −91 dB).

| | Before (commit `6e38811`) | After |
|---|---|---|
| Sound | "has audio", no hits | recognised as no sound |
| Exchanges | none; the whole clip labelled "pause" | none supported; 3.5–14.0 s offered as uncertain ("camera followed the ball, no sound"); nothing labelled pause |
| Featured exchange | none | none (no exchange can be supported without sound) |
| Report text | "no run of strong hits…" | "The file has no sound…" with what the marked stretch does and does not mean |
| Court | not found (assembled view rejected; steady part 16–24.5 s rejected for "fewer than two edges") | found on the assembled view for the whole clip; hold-out: far service line 0.46 m, net top within limit |
| People | 13 tracks, none classified, no players | 6 member tracks, 6 outside the court, 2 undecided; 4 players |
| Picker | old fragment list with everyone, bystanders included | four players; the people behind the fences are not offered |
| Findings | none | none automatically. If the stretch is confirmed by hand: one low-confidence observation, far pair one up one back at 6.8–8.4 s, which matches the frames (the back player hits an overhead) |

Still wrong after the fix: the rally is not detected as an exchange and is not featured, because this copy has no
sound. The offered stretch starts 2 s late and ends 1.5 s late against the frames. The near player in black is in
view for only 2.6 s (the window follows the ball), so the near pair is measured together 11 % of the time and gets
no observation.

## Automatic flow rebuilt: upload → report with no manual step (3 Dec 2026)

Branch `feat/vibora-analysis`. Decisions and failed attempts: `docs/analysis-decisions.md`. Research:
`docs/research-iv/`.

What each result below rests on is stated per row: **stage** (one pipeline stage against hand annotation),
**local** (upload through the local Worker and a local media service, desktop browser, 430 px wide), **deployed**
(production). Nothing here was run on an iPhone.

### What the production history showed before the change (deployed, read-only query, 3 Dec)

No job had failed technically. The twelve most recent videos all ended with `succeeded` jobs and no useful report:
one whole-file proposal waiting for confirmation (0–24 s, the fallback), three merged proposals (0.5–24.4 s on a
31 s clip), four stuck at "choose yourself" with a whole-file point, three with hand-set points that were skipped.
Only two had an analysed point, both set by hand.

### Before and after, same three annotated clips

| | Before (2 Dec code) | After |
|---|---|---|
| Steps to a general report | upload, then confirm or edit each proposed interval | upload |
| Steps to a personal report | choose yourself among every tracked person, sort fragments into four roles, confirm intervals | one tap on yourself, confirm (partner is proposed; a second tap changes it) |
| People offered in the picker: blue wide / red wide / vertical | up to 8 / 11 / 16 tracked people or fragments, neighbouring courts included | 4 / 4 / 4 players, all on the filmed court |
| Seconds marked as play that were not, over three clips | 11.1 s | 2.5 s (1.5 s of it an early start on the blue clip) |
| Largest boundary error | 3.1 s | 1.5 s |
| Intervals with no play at all marked as play | 1 (red, 9–12 s) | 0; two weak stretches are shown as uncertain and not analysed |
| Whole file as one point when nothing is found | yes | removed |
| Featured exchange | none | last supported exchange, in all three clips |
| Findings issued with no manual step | 0 | 2 on the vertical clip, 0 on the two wide clips |

The three clips are the ones the thresholds were tuned on. There is no held-out clip, so this table is a
development result.

### Local end-to-end runs (browser, normal screens only, no API overrides)

| Clip | Timeline shown | Featured | Picker | Report |
|---|---|---|---|---|
| 8088267 vertical, 31 s | play 0–13 (cut at start), play 17–21, uncertain 25–27 | 17.9–21.7, with the note that later hits were not enough to call play | 4 players | General: far pair moved up together (00:04–00:10); near pair one up, one back for 1.5 s (00:18–00:21), low confidence |
| 8088277 blue wide, 31 s | play 17–23, rest pause | 17.9–23.0 | 4 players; 3 people of other courts not offered | No finding. Reason given: the near pair was measured together 48 % of the time |
| 8184336 red wide, 31 s | uncertain 0–1, play 20–24 | 20.5–24.4 | 4 players | No finding, general or personal. Court fit checked on 1 held-out landmark, 0.4 m |

Personal reports on the vertical clip, each chosen with one tap and the confirm button:

| I am | Partner | Result |
|---|---|---|
| near 1 | near 2 | "Moment to check: one of you forward, one back", 00:18–00:21, own distance 4.4 m and partner 7.7 m from the net, what to try, a drill |
| near 2 | near 1 | same moment with the roles reversed |
| far 1 | far 2 | "Both of you at the net", 00:04–00:10, what to keep doing |
| far 2 | far 1 | same finding |

Switching the chosen player recomputed the report in 15–27 s locally with no video work.

Frame review of the two findings (by the agent, on frames with the calibrated lines drawn; not by a coach):

- Far pair at the net: both players move from their service line to inside the 4.5 m line between about 7 s and
  9 s. The measurement is right; the label "at the net" is generous, they are 3.5–4.5 m from it. The far service
  line of this fit was held out and lands 0.35 m off.
- Near pair depth gap: real, 4.4 m and 7.4–7.7 m. The deeper player is hitting an overhead, where one back is
  correct. It is therefore worded as a moment to check, not as an error.

Other checks in the same runs: the play button of the featured exchange starts at 16.4 s and stops at 22.7 s
(exchange 17.9–21.7 plus padding); a timeline segment seeks to its start; the 25–31 s walk to the bench in the blue
clip produced no finding and no advice; re-analysing a point and reloading the page kept the report.

Found and fixed during these runs: the report said "you confirmed 2 intervals" for exchanges nobody confirmed;
tapping the partner in the picker cleared them instead of switching; the AI rewording turned a finding into
"...the strongest weapon in pickleball!" and is now rejected when it adds a sport, shot, outcome, praise or an
exclamation mark that the measured text does not contain.

### Deployed check (production, 3 Dec 2026, desktop browser at 430×932)

A throwaway account registered on the production site, uploaded the vertical sample clip and went through the
normal screens. Upload took 4 s; the report was ready about 4.5 minutes later (the laptop media service). Result:
the same timeline, featured exchange (00:17–00:21) and two observations as the local run. One tap on a player plus
confirm gave the personal finding with its action and drill in about 30 s. The featured play button started the
video at 16.4 s. Afterwards the video, its stored files and the account were removed; production is back to 50
users, 13 videos, 8 reports, 14 points.

Native app: the web export of `mobile/` was opened against the local Worker. The coach list, the report (featured
exchange, timeline, findings) and the picker (four players, one tap assigns all four roles) render from the same
API responses. This is a browser preview of the React Native code. Nothing was run in a simulator or on an iPhone.

### File formats (stage, a 9 s cut of the red clip, 17–26 s)

| File | Result |
|---|---|
| MOV container | same as MP4: exchange 4.4–7.4 s supported, 4 players |
| MP4 without an audio track | 4 players, no exchange. The report says the file has no sound and that exchanges are found from sound |
| Rotation flag 90° | the flag is honoured (512×910 output). The test file is a sideways court, so no players and an uncertain exchange, as expected; no crash |
| Variable frame rate (196 frames in 9 s) | normalised to 30 fps with the same 9.0 s duration; hit times match the MOV run to 0.01 s. The exchange came out uncertain (4.96–7.35): after re-encoding the audio to AAC, fewer hits passed the strong-hit level. The threshold is close to the edge for this exchange |

### Time (local, CPU only, 31 s clip 512×682)

| Stage | Seconds |
|---|---|
| probe + normalize + camera | 13.7 |
| stabilize (sliding crop) | 39.6 |
| court calibration | 36.1 |
| player tracking, 10 Hz | 188.0 |
| audio + exchanges + players | 2.4 |
| upload to report in the browser | about 245 |

Tracking is two thirds of the time. Tracking only around exchanges would cut it, but the picker and the timeline
need players over the whole clip, so this was not done.

### Required actions, and what the camera limits

- General report: upload.
- Personal report: one tap on yourself and confirm. A second tap only to change the proposed partner.
- Never required: court marking, interval editing, sorting track fragments. All three remain as optional tools.
- A ball-following vertical export hides one near player most of the time: pair findings for the near side are
  limited to the seconds both are in view (15 % in the sample).
- The strip of court next to the near glass (about 2 m) is outside every sample frame.
- A rally of one or two hits is shown as uncertain, not analysed.
- No ball, shot type, spin or point outcome is measured, and none is claimed.

## Point editor, proposal review, rally proposals from loudness (2 Dec 2026, evening)

Live Worker version `145ae5ee-6a39-4a01-b437-1afb1ee3b832`; media service on the laptop behind the
tunnel; 390 px Hebrew UI; a freshly registered account verified with a mailed code. Test uploads and
the test account were deleted afterwards.

**Point editor as it was (version `f6dbcb38`), rally clip `8088267_ai(1)`.** One automatic interval,
0-30.07 s. Through the normal interface: open the editor, type the end of point 1 (13), add a point,
type its start (17.7) and end (23), save: **6 actions**, all controls reachable under the sticky
player (291 px free). Saved ranges 0-13 and 17.7-23 exactly; the report recomputed in 19 s without
reprocessing. The pair finding at 20.2-21.8 s was there and its watch button opened the video at
18.2 s (playing, 19.4 s after 1.2 s), with the video in view.

**Copy that promised too much.** The report said "אישור שלו יוסיף ממצאים לדוח" and "רק אז יופק משוב
טקטי". Both are wrong as promises: the estimate behind them is made on the proposed interval, not on
the one the person ends up confirming, and the red clip yields nothing after a correct confirmation.
The texts now say that only a confirmed interval is analysed, that confirming does not guarantee a
finding, and that a finding appears only when what was measured meets the evidence threshold
(Hebrew and English; headline, summary, "מתי שוחק" section, status line, the request card).

**Which cue separates play from pauses.** Scored per half second against the hand annotation of three
clips (`lab/rally_cues.py`, `lab/ball_cue.py`); AUC 0.5 is chance:

| Cue | Rally clip | Red clip | Ball-collection clip |
| --- | --- | --- | --- |
| Both sides moving (court speed) | 0.87 | 0.57 | 0.22 |
| Number of impact sounds nearby | 0.82 | 0.67 | 0.93 |
| Summed loudness of impacts within 1.5 s | 0.86 | 0.77 | 0.97 |
| Small fast blobs over the court (no ball tracking) | 0.48 | 0.37 | 0.62 |

Loudness is the only cue that points the same way on all three, so proposals now come from it
(`padelcv/segment.py`, `loud_intervals`): an interval where the loudness curve passes half of the
clip's own peak, extended while it stays above 30 %. The fast-blob cue is not used
(`padelcv/ballcue.py` is kept for the lab script only).

**Proposals against the annotation** (`lab/segment_check.py`):

| Clip | Annotated play | Proposed before | Proposed now | Boundary error |
| --- | --- | --- | --- | --- |
| Rally `8088267_ai(1)` | 0-13, 17.7-23 | 0-30.07 | 2.75-14.25, 16.75-22.5 | start +2.75 / end +1.25; start -0.95 / end -0.5 |
| Red `8184336_original` | 0-1.4, 19.2-24.3 | 0-29.97 | 0-4.5, 9-12, 17.75-23.25 | end +3.1; one false interval; start -1.45 / end -1.05 |
| Ball collection `8088277_original` | 19.4-23 | 0.48-24.4 | 18-23 | start -1.4 / end 0 |

The two regression cases are met in part: the ball pick-up at 13-17.5 s is no longer inside a
proposal except for 1.25 s at its start and 0.75 s at its end, and nothing is proposed after 22.5 s
(play ends around 23 s). The first 2.75 s of the first rally are missed.

**Why this is not a validated detector.** The thresholds were chosen on these same three clips, and
there is no fourth annotated clip to test them on. Of 15 nearby threshold settings, 3 to 5 give
exactly the annotated number of intervals on all three clips; the shipped one gives a false interval
on the red clip. The movement check that follows is wrong in both directions on the new intervals: it
calls the red clip's 0-4.5 s "corroborated" (1.4 s of it is play) and the two real short exchanges
(red 17.75-23.25, ball-collection clip 18-23) "one-sided". `AUTO_CONFIRM_POINTS` therefore stays off
(it is not set on the Worker), every proposal has confidence "low", and nothing is analysed until a
person decides.

**Review of proposals in the interface.** Proposed intervals are drawn hatched with a dashed outline
on the timeline under the video (a confirmed point is solid), and tapping one plays it. The request
card lists each proposal with three choices: "היה משחק", "תיקון גבולות" (start and end, typed or taken
from the player position), "לא היה משחק". Nothing is sent until "שמירה וניתוח"; an undecided proposal
stays a proposal.

**Live runs with the new proposals (versions `275c8ad0` to `145ae5ee`).**

| Clip | Proposed live | What the person still did | Actions | Result |
| --- | --- | --- | --- | --- |
| Rally `8088267_ai(1)` | 2.75-14.25, 16.75-22.5 (both "corroborated" by the movement check, both shown as proposals) | corrected both intervals to 0-13 and 17.7-23 | 7: "תיקון גבולות" and two typed values per interval, then save | saved exactly; recomputed in 27 s; the same three observations as with the old editor, including the near pair at 20.2-21.8 s |
| Red `8184336_original` | 0-4.5, 9-12, 17.75-23.25 | corrected the first to 0-1.4, discarded the second, corrected the third to 19.2-24.3 | 7 | saved as 0-1.4 and 19.2-24.3; no finding, as before; tapping the third hatched interval on the timeline played from 17.75 s |

Accepting both rally proposals as they stand would take 3 taps but would include 2 s of the ball
pick-up and miss the first 2.75 s; that path was not run live. The personal report on the new upload
was not repeated; the finding checked through the watch button in this session is the one in the
general report of the first upload (same clip, same confirmed ranges, same observation).

Two things found on the way: the three choices first rendered one under another because the class
name clashed with an existing grid rule (fixed in `145ae5ee`), and the report summary counts only
proposals whose confirmation could change the report (one on the red clip) while the card lists all
three.

**Environment.** Windows Smart App Control began refusing the virtual environment's unsigned
`python.exe` launcher during this session. `scripts/start-beta.ps1` now falls back to the signed
interpreter the environment was created from, with the environment's packages on its path; the
service restarted that way and both live runs above went through it.

Production after cleanup: 49 users, 12 videos, 7 reports. That is one video and one report more than
before the session; they belong to an existing account (uploaded 16:44 on 2 Dec) and were left alone.

## Sliding-crop clips, first verified finding, live flow (2 Dec 2026, later the same day)

Live Worker version `f6dbcb38-cd32-4568-bfb8-cc46d222bf49`; media service on the laptop behind the
tunnel; 390 px Hebrew UI; a freshly registered account verified with a mailed code. The two test
uploads and the test account were deleted afterwards (production back to 49 users, 11 videos,
6 reports).

**What was actually blocking a real finding.** The red-court clip was already calibrated
automatically (previous section) and honestly yields nothing: its confirmed play is 6.5 s. The only
other real rally in `sample-videos/` is in the vertical "AI" exports, which were refused because the
crop moves. Measured on both vertical clips, the motion is a pure horizontal shift of a fixed
camera's picture (scale change at most 0.05% per step, rotation at most 0.05 degrees, vertical
movement under 1 px, pan range 600–700 px), so the fixed view can be rebuilt
(`padelcv/stabilize.py`, described in `docs/architecture.md`).

| Check | Result |
| --- | --- |
| Rebuilt view of `8088277_ai` against its uncropped original `8088277_original` | same picture at scale 1.334: correlation 0.93, median difference 4 grey levels; drift 0 px |
| Rebuilt view of `8088267_ai(1)` | 1110 x 683 canvas; court calibrated on it by the outline method, reprojection 2.8 px, line support 0.96 |
| Fixed-camera red clip | "the picture does not pan": left on the normal path |
| Rendered tests (`tests/test_stabilize.py`) | sliding crop recovered within 1.5 px with a walker and a fixed logo in the frame; a steady picture and a zooming one are refused |

**Calibration failure on the red clip, reproduced.** The outline method alone still fails on its
background image (reprojection 6.88 px over the 6 px limit, line support 0.667; re-run today), which is the failure
users saw. The model fit that is tried first is valid (1.83 px, line support 0.91, held-out far
service line within 0.40 m). Live: "כיול המגרש: נמדד", and manual marking is no longer offered for it.
A real corner camera is still covered only by the rendered test; no such footage exists here.

**Rally detection, checked separately.**

| Clip | Annotated by eye | Automatic proposal | Verdict |
| --- | --- | --- | --- |
| Ball collection (`8088277_original`), regression | play only 19.4–23 s | 0.5–24.4 s, visual check "one-sided motion" | not corroborated, not analysed, confirmation requested: unchanged |
| Red court (`8184336_original`) | play 0–1.4 s and 19.2–24.3 s | one interval 0–30 s, unconfirmed | too coarse; confirmation requested |
| Different rally (`8088267_ai(1)`) | play 0–13 s and 17.7–23 s, ball picked up 13–17.5 s, play over after 23 s | one interval 0–30.1 s, 47 impact sounds, both sides moved around 34 of them: "corroborated" | play is detected, but the pause inside it and the end are not; confirmation requested |

Active play is recognised on the new clip and the pause on the old one, but boundaries are not
reliable on any of the three, so `AUTO_CONFIRM_POINTS` stays off and the person confirms.

**Live run, red clip (processed once).** Upload to general report: 170 s (queue 10 s, probe and
normalise 14 s, camera 20 s, calibration 2 s, tracking 93 s, audio and assembly 23 s, analysis 8 s).
User actions: 2 (choose the file, "העלאה וניתוח"). The page said "מחכה לכם" with the request to
confirm when play happened. After confirming 0–1.4 s and 19.2–24.3 s, each viewpoint was chosen in
the picker (4 taps: "זה אני", self, partner, confirm; recomputed in 19–25 s without reprocessing):

| Viewpoint | Tracks chosen | Confirmed ranges after the switch | Video time 1.2 s after tapping each point | Overlay at 21 s | Findings |
| --- | --- | --- | --- | --- | --- |
| A + B | me 3, 10, 14, 18; partner 1 | 0–1.4, 19.2–24.3 | 0.5 s, 20.3 s | "אני" on the near-left player, "שותף/ה" near-right | none |
| B + A | me 1; partner 3, 10, 14, 18 | unchanged | 0.4–0.5 s, 20.4 s | swapped | none |
| C + D | me 2; partner 4 | unchanged | 0.4 s, 20.4 s | "אני" far-left, "שותף/ה" far-right | none |
| D + C | me 4; partner 2 | unchanged | 0.4–0.5 s, 20.4 s | swapped | none |

No finding on the red clip is the correct result: nothing in 6.5 s of play meets the thresholds, and
the page says "הושלם — ראיות חלקיות" with the reasons. The picker used to leave eight track fragments
for the user to sort; it now assigns a fragment that is seen at the same time as one of the chosen
pair to the other one (`web/src/client/teamFill.ts`), which got all four viewpoints right.

**Live run, rally clip `8088267_ai(1)` — the positive check.** Upload to general report: 199 s
(stabilise 43 s, calibration 3 s, tracking 95 s). User actions to the general report: 2; one more
step to confirm play (0–13 s and 17.7–23 s); 5 to the personal report ("זה אני", self, move to a frame
where the partner is in the crop, partner, confirm).

General report after confirmation, each observation checked against frames:

| Observation | Time | Footage |
| --- | --- | --- |
| Far pair: both in the net zone (up to 4.5 m) for 2.2 s | 6.8–9.0 s | correct: both stand side by side in front of their service line; it is mid-court rather than tight on the net, and the text states the 4.5 m definition |
| Near pair: one forward, one back, up to 3.4 m apart for 1.6 s | 20.2–21.8 s | correct (see below) |
| Near pair: both in the left half for 1.3 s | 20.9–22.2 s | correct but marginal: the back player is 0.7–0.9 m left of the centre line |

**Verified finding (personal report, me = the near player in black, partner = striped shirt):**
"אחד מכם קדימה והשני מאחור", 20.2–22.0 s, watch range 18.2–23 s, confidence medium.
"את/ה כ-4.3 מ' מהרשת, השותף/ה כ-7.6 מ' מהרשת", gap up to 3.4 m for 1.8 s. In the footage the player in
black walks up from the service line to mid-court at 19–20 s and stays there while the partner
plays an overhead (21 s) and a low ball (22 s) from behind the service line. Action given: call
"עולים" and check the partner follows, otherwise stop together at the service line. The watch button
opened at 18.2 s and the overlay marked the right two players on the panned picture. The first
version of this finding was titled "at the net"; at 4.3 m that overstated it, so the title now says
"at the net" only within 3.5 m and the distances are shown.

Limits that remain: one finding, one clip, one annotator. In the first rally of that clip the
partner is outside the crop almost all the time (pair measured 0–16% of it), so nothing about the
pair is said there. Ball, shot type and outcome are still not measured. Rally boundaries still need
the person. The ball-collection clip still says confirming would add findings. A phone-held or
physically panning camera is still not calibrated.

## Automatic flow: calibration without the near baseline, rally cues, general report (2 Dec 2026)

Priority change: upload → analyse → report with no step in between. Manual court marking and point
editing are fallbacks. Method details are in `docs/architecture.md`.

### Why the red-court clip failed before (recorded baseline, build b7bf894)

`pushit_clip_clip_8184336_original.mp4`, 31.4 s, fixed camera behind the near baseline.

| Stage | What happened | Why |
| --- | --- | --- |
| Camera | one static segment, 0–31 s | correct |
| Court calibration | fit found, **rejected**: reprojection 6.9 px (limit 6), line support 0.67 | the old method fits the four-sided outline of the court surface. The near baseline and both near corners are outside the frame, so the bottom side of the outline is the frame edge, not a court line |
| Positions | none; every track has no side | follows from the rejected calibration |
| Point segmentation | **one** interval, 0–29.97 s, 22 impacts, "unverified / no court positions" | proposals come from audio only. Impacts continue through the 18 s pause (balls being hit back, neighbouring courts), so no silence splits the interval. The real play is 0–1.4 s and 19.2–24.3 s |

The blue-court wide clip (`8088277_original`): one interval 0.48–24.4 s, of which only 19.4–23 s is
play; the rest is a player collecting a ball. Its calibration worked with the old method.

### Automatic calibration, measured

| Clip | Result | Hold-out landmarks (never used in the fit) | Cross-check |
| --- | --- | --- | --- |
| Red court (near baseline off-screen) | **valid** | far service line 0.40 m / 3 px off (33 of 34 samples); net top not measurable (scatter 0.3 m) | vs. the hand marking of 1 Dec: median 0.37 m, max 0.69 m |
| Blue court wide | **valid** | far service line −0.35 m / −3 px; net top 0.02 m | vs. the old outline calibration: median 0.16 m, max 0.58 m |
| Rendered court, camera behind the baseline, near baseline + corners off-screen | valid, floor error < 0.35 m against the true camera | both | test |
| Rendered court, camera at a near **corner** | valid, floor error < 0.35 m | both | test |
| Rendered court with the far service line painted about a metre off | **rejected** by the hold-out check | far service line | test |

* Three random seeds per real clip give the same camera (≤ 0.04 m apart on the red court, ≤ 0.01 m on the blue).
* The hand marking of 1 Dec had put the three far-service-line landmarks on a fence shadow about 5 px
  below the painted line; the automatic ridge detector first made the same mistake and was corrected.
* **Not verified on footage: a real corner camera.** Both real samples are filmed from behind the
  middle of the near baseline. The corner case is covered only by a rendered court.
* A far service line that is 3 px wide leaves the hold-out check with about 0.4 m of resolution at
  that depth. Positions near the far back wall carry that uncertainty.

### Which cues separate play from not-play (`lab/rally_cues.py`)

Scored per half second against the hand annotation; AUC 0.5 = useless, 1.0 = perfect.

| Cue | Red court (7.0 s play / 24.5 s not) | Blue court (3.5 s / 28.0 s) |
| --- | --- | --- |
| fastest near-side player | 0.80 | 0.15 |
| fastest far-side player | 0.42 | 0.62 |
| both sides moving (the slower side's fastest player) | 0.57 | 0.24 |
| total player speed | 0.66 | 0.47 |
| audio impacts within ±1.5 s | 0.67 | 0.93 |
| both sides moving, gated by an impact | 0.57 | 0.32 |
| visible ball motion | not usable: the earlier lab run detected the ball in 1.7 % of frames |

A threshold chosen on one clip and applied to the other: precision 0.00 / recall 0.00 one way,
precision 0.24 / recall 1.00 the other. **No cue or combination transfers between the two clips.**
During the blue clip's exchange the near player stands still and the partner is out of frame; during
both pauses people walk faster than they move in play. With the new calibration the existing
"both sides moved around impacts" check labels the whole 0–30 s interval of the red clip
"corroborated" although 18 s of it is a pause — it would have been wrong to trust it.

Consequence: automatic confirmation is **not** enabled (`AUTO_CONFIRM_POINTS` stays off). Validation
needs separately annotated clips with real rallies; the available footage holds 10.5 s of play in
two clips, which is also the data any rule would have been tuned on. What changed instead: the
report asks for confirmation only when the interval would yield a finding if it were play.

### Engine results on the red clip (local, real tracking data, new calibration)

| Run | Result |
| --- | --- |
| No input at all (general, automatic interval) | no findings; "one interval awaits confirmation — confirming would add findings" (5 would-be observations about the far pair, at 0, 2.8, 10.9, 13.3 and 23.6 s - four of the five start inside the pause or after the point; none is shown) |
| General, play confirmed as 0–1.4 s and 19.2–24.3 s | empty report. Measured: the far pair 3.6 m apart in depth for 3.7 s from 19.2 s — the serve-return formation, which is correctly not reported |
| Four viewpoints, same confirmed play (near-left, near-right, far-left, far-right as "me") | empty report in all four; coverage of the selected player 0.77–1.0 |

The empty report is the correct answer for 6.5 s of play made of the end of one rally and one served
point. **No positive coaching finding has been verified on real footage.**

### Live beta, 2 Dec 2026 (Worker version a6a21108, media service on the laptop, 390 px Hebrew UI)

| Clip | Ran automatically | User had to intervene | Result |
| --- | --- | --- | --- |
| Red court, near baseline off-screen | upload -> general report in 3 min 14 s; court calibrated (0.4 m against the held-out far service line) | to get tactical analysis: mark when play happened (0-1.4 s, 19.2-24.3 s). For a personal report: select yourself, including joining the broken tracks of one player (11 tracks for 4 players) | no findings before confirmation; after it, empty general report and empty personal report from each of the four viewpoints (selected player measured 84-100 % of the confirmed time) |
| Blue court, ball collection | upload -> general report; court calibrated (0.3 m against two held-out landmarks) | none taken | no tactical finding; the interval is shown as "impacts heard but only one side moved - possibly ball collection" and awaits confirmation |
| Vertical moving crop (`8088267_ai`) | upload -> general report | none; no court marking is offered because the picture moves, and no confirmation is requested because it would add nothing | no positions, no findings; the report says the crop moves 100 % of the time |

The three uploads were deleted afterwards. Nothing was sent to Gemini.

**Verified useful finding: none.** The footage holds 10.5 s of play in total and its correct report is
empty. What is verified is the negative side: no finding is produced for a pause, ball collection or a
moving crop. One weakness remains visible: for the ball-collection clip the report still says that
confirming the interval would add findings; a user who confirms it unchanged would get observations
about a pause.

## Red-court clip with manual court calibration (1 Dec 2026)

`pushit_clip_clip_8184336_original.mp4` (31.4 s, fixed high camera, private, git-ignored). Automatic
calibration fails on it (red floor, shadows), so before this change nothing was measured. Run on the
live beta through the Hebrew UI; no video, frame or audio was sent to Gemini.

**Calibration.** Frame 0:14, 9 landmarks: both far corners, the three far service-line intersections,
the centre line under the net, the three near service-line intersections. The near corners are below
the frame and were not marked. Leave-one-out check: worst landmark 0.65 m (accepted limit 0.6 m, or
marking precision in the image up to 1.0 m). While marking, the UI refused 5 points on the far side
only (too narrow) and 6 and 8 points (a landmark disagreed with the rest). The projected lines were
compared with the painted lines on a full-resolution frame: they coincide at the far end and the net;
the near service line is off by a few pixels at the left wall. The last ~1.9 m by the near glass is
outside the frame and is reported as not measured.

**Players** (letters as in the picker): A and B near side (A left), C and D far side (C in white).
Positions were compared with the footage at 0.5 s steps in both windows; side, depth and left/right
agree with what is visible for all four.

**What the footage shows.** 0.0–1.4 s: the end of a rally, C and D both forward, the ball passes A
and B. 1.4–19 s: no play (C walks to the back glass with his back to the net, D picks up a ball at
9 s, B walks to the net). 19.2–24.3 s: A serves at about 20.5 s, comes forward to ~5 m, plays a ball
at 22.2 s, goes back for a lob; the ball is past A at about 24.5 s. About 6.5 s of live play in all.

**The proposed first window was wrong.** It was 0–9.5 s and had been confirmed unchanged. With it,
the C/D report said "retreated from the net alone" (C, 1.6–3.1 s) with a 7.3 s depth gap. The movement
is real and correctly measured, but it is a walk after the point, so the advice was unsupported. The
window was corrected to 0–1.4 s. The engine cannot detect this without the ball; the confirmation step
is the only guard.

**Engine corrections made from this review** (all make findings harder to produce, none easier):
a movement ends when the player stops (was: lasted while they stood still, "moved back in 7.3 s" for a
1.5 s run); a one-up-one-back gap that exists from the first second of a point (serve and return
formations) is not reported as "went to the net alone"; a gap caused by the back player's retreat is
reported once, as a retreat; when two fragments of one player overlap, the more confident detection is
used; minimum durations count real seconds (a 1.4 s run passed a 1.5 s minimum).

| Viewpoint | Windows analysed | Findings | Checked against footage |
|---|---|---|---|
| A with B | 0–1.4, 19.2–24.3 | none | A's serve-and-approach (8.3 → 5.2 m, 20.0–21.2 s) and retreat (5.4 → 8.2 m, 21.7–23.5 s) are measured correctly; B stays 3–6 m, so no gap ≥ 3 m lasts 1 s. Empty is correct. |
| B with A | same | none | Same observations with roles swapped (A's movements listed as the partner's). Consistent. |
| C with D | same | none | Second window: C at ~3 m, D at ~6.5 m from the first second (D receives the serve) — return formation, not reported. Empty is correct. |
| D with C | same | none | Same gap with roles swapped. Consistent. |

Every recompute (calibration save, boundary correction, eight player switches) moved the video to
"analyzing" and then showed a report at the new revision; no report of another player or an earlier
calibration was displayed at any point.

**Positive acceptance check: not passed.** The flow from calibration failure to a recalculated report
works, but this clip cannot support a coaching finding: its live play is 1.4 s plus one 5 s serve
point, and the only positional pattern in it that exceeds the thresholds is a return formation. No
other clip with a clear rally is available (the other samples are the ball-collection clip and
moving-crop exports). A static wide clip with one or more rallies of 10 s or longer is still needed.

### Regression on the other two clips (live beta, same build)

* **Wide ball-collection clip** (`8088277_original`): calibrates automatically (no marking offered). The
  audio proposal 0.5–24.4 s stays unconfirmed and yields no tactical findings; the report asks to confirm
  when the point was played. With the real exchange confirmed (19.4–23 s) the report is empty and says
  why: both partners were measured together only 27% of the time.
* **Moving-crop export** (`8088277_ai`): the report says the camera/crop moves 40% of the time and that
  positions are not measured there. Court marking is offered only for the still segments (the marker
  states "00:03–00:16"), and the server refuses a marking placed at 1 s or 20 s (`camera_moving`). The
  still segments show one corner of the court, with fewer than the 5 landmarks a marking needs.

During this run the laptop slept and the quick tunnel died (jobs showed "media service responded 530").
The watchdog restarted the tunnel and re-published its address on its next run, and the queued jobs
completed without intervention.

## Wide original — corrected timeline

Re-annotated from frames sampled at 2–5 per second, after the Gemini video experiment
(`docs/gemini-video-experiment.md`) contradicted the first annotation.

| Time | What happens | Confidence |
|---|---|---|
| 0–2 s | All four players stand near their back walls. A ball lies on the near side close to the net | high |
| 2–9 s | A (black shirt) walks forward, bends down and collects the ball at about 6–8 s. B stands with hands on hips; C and D stand | high |
| 9–14 s | A stays near the net, right of centre | high |
| 14–19 s | A walks back to the left back position | high |
| ≈19.5 s | B hits a serve from the right. Ball visible in the air by 19.8 s; strongest audio onset at 19.4 s | contact time ±0.2 s |
| 19.5–≈22.5 s | Short exchange: C and D move and play the ball; last strong audio onset 22.4 s. A stands still and never hits. **B is outside the frame** (behind the visible strip) for all of it | start high; end ±1 s |
| ≈22.5–25 s | No hit seen or heard. D drifts to the right side | medium |
| 25–31 s | B reappears and walks forward along the right side to the bench; D walks to the net and out of frame | high |

Not determinable from this footage: whether the exchange was a competitive point or a warm-up feed,
whether B hit again after the serve, and how the exchange ended.

**Verified play interval: about 19.4–23 s.** Everything before it is a pause; everything after 25 s
is players leaving.

## What went wrong, and the fix

* The pipeline proposed **0.48–24.4 s as one point** from audio onsets alone. The onsets before 19 s
  are not hits on this court (neighbouring courts, a ball being bounced). The first annotation
  accepted that interval and read A's ball pick-up as "a low volley at 7.7–7.9 s".
* The measured positions were correct. The error was treating a pause as play: "A forward while B
  stays back" is true of someone fetching a ball.

Fix (in the code now):

* **Tactical findings are issued only for confirmed points.** A point is confirmed when a person
  sets or accepts its boundaries in the point editor. An audio proposal is a candidate: it is shown,
  analysed as `unconfirmed`, and produces no observations, findings, patterns or priorities. The
  report's headline and a notice ask the user to mark when the point was played; saving the editor
  confirms the points and recomputes the report.
* The media service attaches **visual evidence** to each candidate (did someone on each side of the
  net move around each impact?). On this clip it does **not** separate play from pause: it scores the
  pause higher (7 of 14 impacts with motion on both sides) than the real exchange (2 of 7, because B
  is out of frame and A stands still). It is therefore stored and tested but **not trusted**: the
  switch that would let it confirm points (`AUTO_CONFIRM_POINTS`) is off by default and should stay
  off until the check is validated on annotated clips.

Result on this clip (real tracking data, `web/scripts/run-engine.ts`):

| Input | Status | Findings |
|---|---|---|
| Automatic proposal 0.48–24.4 s, not confirmed | unconfirmed | 0 — the app asks for confirmation |
| Exchange confirmed as 19.4–23 s | partial | 0 — pair analysis unavailable (B measured 27 % of the time); A does not move |
| Pause 0.5–18.5 s, if a user wrongly confirmed it | analysed | the 3 old findings return |
| Bench walk 25–31 s, if a user wrongly confirmed it | analysed | 1 false finding ("staggered advance", B walking to the bench) |

The last two rows are the remaining exposure: a user-confirmed interval is trusted. The correct
output for this clip is an **empty report with the reason stated**, and that is what a correctly
confirmed point now gives.

### Validation beyond this clip — not done

The request was to validate on separately annotated clips with real rallies and pauses, reporting
false findings during pauses and missed rallies separately. That could not be done:

* Only two clips exist here. The second (vertical AI export) cannot be calibrated, so it produces no
  findings in any case and says nothing about the gate.
* Neither clip contains a rally of more than one or two shots with all four players in frame.

What can be stated: with confirmation required, **false findings during unconfirmed pauses are zero
by construction** (tested), and **no rally is analysed until someone confirms it**, so the "missed
rally" rate of the automatic path is 100 % by design. The open question — whether any automatic
check can safely confirm play — needs roughly ten or more annotated clips containing both real
rallies and between-point pauses, from more than one court and camera.

## The clips

| | Wide original | Vertical "AI" export |
|---|---|---|
| Size / rate | 910×512, constant 30 fps, 932 frames, 31.07 s | 512×682 portrait, 930 frames, ≈30 fps, 31.0 s |
| Audio | mono AAC 44.1 kHz | mono AAC |
| Rotation metadata | none | none |
| Camera | fixed, behind one back wall | same court and camera, cropped ≈1.33× and continuously re-framed |

The two files are **not** the same moment: audio cross-correlation and visual registration found no
consistent time offset. They are treated as two independent examples.

## Wide original — first manual annotation (SUPERSEDED — wrong, kept for the record)

Neutral ids. Near pair: **A** (plain black shirt, left) and **B** (striped shirt, right). Far pair:
**C** (left) and **D** (right).

* Rally: first audible hit ≈2.0 s, last ≈22.4 s.
* A moves from the back to the net early in the rally and plays a low volley at ≈7.7–7.9 s
  (audio onset at 7.86 s).
* B stays near the back for most of that time, then chases a ball to the back-right corner and
  leaves the frame at ≈20.2–20.6 s.
* The near back strip is not visible: the floor is visible only up to ≈17.7 m of the 20 m.

## Wide original — what the pipeline measured (positions are right; the "point" and the findings are not)

| Step | Result |
|---|---|
| Camera motion | 1 segment, static 98 % of the clip |
| Court calibration (automatic) | homography + one radial term; reprojection error 3.0 px; 93 % line support; net centre predicted at 166 px vs ≈161 px observed; near service line 437.7 px vs 437.5 px |
| Player tracking | A = track 2 (0–31 s). B = track 1 (0–20 s) **and** track 11 (26–31 s). C = track 4, D = track 3. Three more tracks are bystanders / off-court (on-court fraction ≤ 0.03) |
| Audio onsets | matched the visually confirmed hits within ≈0.1 s |
| Point proposal | one point, 0.48–24.4 s (rally audible 2.0–22.4 s) |
| Ball | classical colour+motion detector: unusable (338 noisy tracks; 1.7 % coverage after tightening). No ball output is used |

Report for "me" = A, partner = B (bad-play mode):

| Finding (all three are false positives: this span is a pause) | Interval | Confidence | Agreed with the first, wrong annotation? |
|---|---|---|---|
| "You went to the net alone" — A advanced from ≈7.1 m to <1 m from the net; depth gap up to ≈6.3 m for ≈12.4 s; gap closed at ≈14.4 s | 2.0–17.1 s | high | Yes: A is at the net for the 7.8 s volley while B is deep |
| "You took the net while the opponents were back" (positive) | 2.0–13.6 s | medium | Yes: C and D are both deep in that span |
| "Both of you on the right half — left half open" for ≈6.8 s | 5.7–12.5 s | high | Plausible from the frames (A drifts right of centre); not independently measured |

Coverage reported to the user: 1 of 1 point analysed; 23.9 s of 31.1 s inside a point.

### Errors and weaknesses found

* **Identity**: B's track breaks when B leaves the frame and resumes under a new id. Automatic
  re-linking did not join them (appearance similarity below threshold after a 6 s gap), so the user
  must mark both fragments as the partner. The picker supports this.
* **Timing**: the point proposal starts 1.5 s before and ends 2.0 s after the audible rally by
  design; the end boundary is where a real point-end detector is missing.
* **Evidence clip length**: the "net alone" finding spans 15 s but its one-tap clip is capped at
  10 s, so its last moment (gap closing at 14.4 s) is reachable only through its own timestamp.
* **Depth by eye is unreliable**: while annotating, a visual read of contact sheets placed a far
  player mid-court at 12 s; the measured box bottom (170 px) put that player near the net line,
  and the calibration was right. This happened twice and is the main reason positions are measured
  rather than asked of a vision-language model.
* **Speed**: 4–7.5 minutes for a 31 s clip (tracking stage 250–440 s depending on machine load).

## Vertical AI export — same flow

| Step | Result |
|---|---|
| Camera motion | moving 100 % of the time (crop pans continuously) |
| Court calibration | none (correctly refused) |
| Tracking | 20 raw tracks, 5 automatic re-links, 15 selectable fragments; no court side or position for any of them |
| Point proposal | one point, 0–30.1 s |
| Report | **0 findings.** Point marked "skipped"; summary says the evidence threshold was not met; limitations list the moving crop, the missing calibration, and the unanalysed ball and technique |
| Processing time | ≈9.5 minutes (tracking 521 s — no calibrated far-court region, so the slower tiled detection path runs) |

This is the intended behaviour: the product declines to coach from footage it cannot measure,
instead of guessing. Two defects were found on this run and fixed: an English reason string
appeared in the Hebrew report, and the text offered manual calibration, which the app does not
have. What remains weak: the player picker shows 15 fragments for 4 people, which is tedious, and
the user gets no findings at all — only an explanation.

## End-to-end behaviour verified locally

* Upload in two 16 MiB parts → queue → media service → progress callbacks → artifacts → player
  selection → per-point analysis → report, for both clips.
* Wide clip: client disconnected right after upload; processing finished with nothing connected;
  the report was there on reconnect.
* Signed playback URL: `206` with `Content-Range`; the same path without a signature: `403`.
* In a 390×844 browser: right-to-left layout with no horizontal overflow, video loads, tapping a
  finding seeks to its clip and plays, tapping a timestamp seeks to that moment.

Not covered by these runs: a real iPhone, a real full match, the cron recovery path, the deployed
stack, and a live Gemini call.

## Where the time goes (wide clip, 27 Nov 2026)

Measured with `lab/profile_track.py` on the development laptop (Intel i5-1334U, 10 cores / 12 logical,
CPU only, Balanced power plan, about 1 GB of free RAM, editor and browser running).

Whole pipeline, from the stage checkpoints of the end-to-end runs: probe 3 s, normalise 9 s, camera
check 5 s, calibration 0.2 s, audio 5 s, **tracking 237–440 s**. Tracking is 90–95 % of the run.

Inside tracking, per sampled frame (30 frames, 2 detector passes per frame — full frame plus the
upscaled far-court region):

| Step | ms per frame | Share |
| --- | --- | --- |
| YOLOX-s inference (ONNX Runtime, CPU) | 913 | 87 % |
| Frame decode (ffmpeg pipe) | 112 | 11 % |
| Resize, box decode, NMS | 19 | 2 % |
| Tracker association + appearance | 4 | < 1 % |

So the runtime is person detection: 311 frames x 2 inferences x roughly 0.4–0.5 s each.

The spread between runs (4–7.5 minutes for identical work) is the machine, not the code. The same
inference measured 200–1000 ms in repeated sweeps, two back-to-back identical tracking runs took 237 s
and 280 s, and Windows reported the CPU clocked at 1.3 GHz. Timings from this laptop are only good to
about +/-50 %.

### What was tried

| Change | Tracking time | Findings on the wide clip | Kept? |
| --- | --- | --- | --- |
| Baseline: 10 Hz, 11 inference threads | 237 s | staggered advance, net vs deep opponents, same half | — |
| 8 inference threads (faster in an isolated sweep) | 280 s | identical tracks and findings | No — not faster in a full run; reverted |
| 5 Hz sampling (155 frames instead of 311) | 337 s | **before fix:** 1 of 3 (pair coverage read as 41 %). **After fix:** the same 3, start times within 0.1 s | Fix kept; default rate unchanged |

Two conclusions:

- **No speed-up was demonstrated.** The 5 Hz run did half the detector work and still took longer on
  the wall clock because the machine slowed down during it. The clip default stays at 10 Hz;
  `CLIP_TRACK_HZ` and `MATCH_TRACK_HZ` now let an operator choose, and the comparison should be
  repeated on the real host.
- **The 5 Hz test found a real bug.** The engine's resampler only accepted a tracked position within
  0.075 s of each 10 Hz grid point, so on 5 Hz data every other sample was treated as "player not
  seen". Full matches are tracked at 5 Hz by default, so match analysis would have skipped
  pair-coordination findings. The tolerance now follows the rate the video was tracked at
  (`web/src/shared/coach/series.ts`), with a regression test.

Not tried, in order of expected gain: a GPU or a host with stable CPU; merging the two detector
passes into one batched call; a smaller detector (YOLOX-tiny) for the full-frame pass, which needs a
recall check on far-court players first.

## Live Gemini check (27 Nov 2026)

`npx tsx scripts/gemini-check.ts he` from `web/`, with the key in `web/.dev.vars`. It sends one
synthetic finding built from the test fixture (979 bytes of text; no footage, frames or ids).

- `gemini-3.8-flash` answered 503 "high demand" on every attempt that day, and one call timed out
  at 20 s. The polish step therefore now tries one fallback model (`gemini-3.5-flash-lite`) on
  429/503/timeout, with a 12 s limit per attempt.
- Through the fallback: HTTP 200 in 3.1 s, one rewrite accepted, none rejected; every field other
  than title/interpretation/action byte-identical. The Hebrew rewrite kept the meaning and added a
  friendlier tone.
- Invalid key: HTTP 400, logged as `llm.http_error` with status only, no second attempt, report
  returned unchanged.

Not checked: the primary model's rewrite quality (it never answered), polish on a real report inside
a deployed Worker, and the data-use terms of the key's account tier.

## VolleyAlley release: highlight reel, venue communities (5 Dec 2026)

Commits `e2e124b` and `fbac9e2` on `feat/vibora-analysis`. Migration `0009_reels_venues.sql` (additive)
applied to production. Row counts before and after the release and its tests: 50 users, 13 videos,
1 listing.

### Checks

| Suite | Result |
|---|---|
| `web`: `npm run typecheck`, `npm test` | clean; 104 tests pass (3 integration tests and 5 unit tests are new) |
| `mobile`: `npx tsc --noEmit`, `npm test`, `expo-doctor`, `expo export -p ios -p android` | clean; 16 tests pass; 20/20; both bundles build |
| `media-service`: `pytest` | 47 pass (5 new for the reel) |
| `web/scripts/e2e-reel.mjs` against a local Worker and a local media service | 24 checks pass |

### Highlight reel

Local run, four authorized sample clips uploaded as sources: portrait MP4 with sound, landscape MP4 with
sound, a silent MOV, and a MOV with 90° rotation metadata. Result: 33.2 s, 720×1280, H.264 + AAC, opening
card with the name, each clip shown whole over a blurred fill, the rotated clip turned as its metadata
says. None of these sources had an analysis, so every excerpt was chosen from sound or movement and is
marked "לא ודאי" in the editor.

Production, in a browser at 390 px with two throwaway accounts (codes arrived by mail from "VolleyAlley"):

- Owner: profile section → three uploads → automatic creation → left the page for 20 s while it rendered
  and came back to "יוצרים את הסרטון" → draft of 32.5 s → moved the start of the first excerpt by half a
  second and regenerated (the old draft stayed on screen until the new one was ready) → previewed →
  "פרסום בפרופיל" stays disabled until the permission box is ticked → published.
- Viewer: poster and play button under the owner's name; playback at 720×1280 with sound; seeking to
  0:20; a byte-range request answers 206. The profile answer holds only the two links, duration, size
  and date. The viewer's link rewritten into an owner link, and a guessed source path, answer 403.
- Unpublish: the owner keeps the draft; the links the viewer already held answer 404; the profile shows
  no reel.
- Block, private profile, follower removal, signing out, a failed render with retry, duplicate and stale
  callbacks, and a replacement that fails while a reel is published are covered by the integration
  tests, not by the production run.

Media links are signed, last an hour and carry the viewer they were made for; a native video player
cannot send a session header. Each request re-checks that viewer's session, blocks and follow state, so
a link stops working when access does. Within that hour a link that leaks plays for someone else as
long as the original viewer still has access.

### Venue communities

- Production: the two existing venues were verified and got one community each (a second verify returned
  the same conversation). With the test accounts: a non-member gets 404 on the messages and on joining a
  proposal; after joining, the last seat of a two-seat proposal turned it "full" with one announcement;
  leaving reopened it; the organizer cancelled it.
- Details, quick actions and the report form were checked in a local browser on a venue with every field
  filled; the links are `tel:`, the stored booking address, and map links built from stored coordinates.
  The production venues have no verified details yet, so their cards show the name only and no actions.
- The proof that browsing, chatting and proposing send no provider request is in the integration test
  (provider call counters stay unchanged). It was not instrumented in production.

### Discovery

Every 14 days (7, 14 or 30 from the admin page), four requests per five-minute tick, at most 120 requests
per run, resumable from the failed search.

- Google Places Text Search runs with the field mask `places.id,nextPageToken`: Google's price list puts
  that on the "Text Search Essentials (IDs Only)" SKU with no usage cap. Only place ids are stored. A
  Google candidate therefore has no name in the queue; the admin opens it on the map from the queue.
- OpenStreetMap through public Overpass servers. On the release night `overpass-api.de` answered 502/521
  or took 40 s, and two mirrors returned an HTML error page with status 200. The sync now rotates over
  four instances, waits up to 55 s and treats a non-JSON answer as a failure.

Not run on a phone or a simulator. See `mobile/PROGRESS.md` for the native build status.

## Redesign, bottom bar and the venue backlog, 5 Dec 2026

Production Worker version `8c17d387-3254-4c2c-bda9-690a4cd85229`, commit `303546a`.

### Design

One light theme on web and Expo: paper `#F7F4EE`, white surfaces, charcoal text, hairline dividers and one accent,
deep green `#1E5B45`. The display face stays for the wordmark only. Motion is a short press and sheet transition and is
off under "reduce motion". The Figma file (17 screens, components, variables, a clickable flow) was built after the
code direction and uses labelled fixtures: no member footage was uploaded to Figma. The file is on a plan with three
pages, so the screens share the first page and the components share the library page.

### Bottom bar

Hebrew, measured in the rendered production page at 390 px and 1280 px, right to left: יד שנייה, המאמן שלי, הוספה,
פיד, צ׳אט; no label clipped; the bar is fixed to the bottom on feed, My Coach, second hand, chat and the court
directory. English reads the same list from the left. Page content ends 16 px or more above the bar. The chat composer
with the keyboard open was checked by forcing the keyboard state in a desktop browser (the bar steps aside and the
composer stays in view); a real on-screen keyboard was not tested.

### Venue backlog

`web/data/venue-decisions-2026-12.json` holds one final status for each of the 108 candidates that were waiting
(107 from Google Places, 1 from OpenStreetMap; the two other OpenStreetMap candidates were matched), and
`node scripts/venue-import.mjs data/venue-decisions-2026-12.json --remote` applies it.

| Status | Candidates |
| --- | --- |
| Verified and imported | 30 |
| Matched to a record that already existed (2 first-party venues, 2 OpenStreetMap candidates) | 4 |
| Duplicate of a verified venue (host site or second map pin) | 8 |
| Not a padel venue (tennis only 11, shop or brand 7, coach 4, office 1, other kind of place 16, outside Israel 2) | 41 |
| Unresolved, left in the queue with the reason | 25 |

Production after the import: 34 venues, each with one community; 25 candidates in the queue; 53 rejected or merged.
Running the import a second time left every count and every community id unchanged, including the two communities that
existed before. Of the 34: 29 have a booking link (16 of them a booking system shared by a chain, shown with a line
asking the member to choose the branch), 4 more have a website only, 30 have a phone, 31 can be navigated to (21 by
coordinates from OpenStreetMap, 10 by verified address). One venue (PadeLir, Ramat Gan) is known from OpenStreetMap
only and has a name and a city.

Sources: venue facts were read from the venue's own site or official booking page. To find those sites, one Place
Details request was made per Google candidate (107 requests); the answers were used as leads and kept only in an
ignored working folder. The database and the repository hold the place ids and nothing else from the provider.
Coordinates were geocoded from the first-party address with OpenStreetMap Nominatim and kept only when they fell
within 600 m of the candidate.

Checked in production with two throwaway accounts: directory count and search by city, alias and English name; a
complete card (booking, phone, three navigation choices, propose a match); three branches of one chain with their own
addresses and coordinates; a venue with a name only (no action buttons); both accounts joined one community, one
proposed a match with a court number and level, the other joined and withdrew, the organizer cancelled. The provider
request totals in `venue_sync_runs` were the same before and after (36 and 36). The accounts and what they created
were deleted afterwards.

Tests: web 106 pass, mobile 19 pass, media service 47 pass.

## Clips that found the point and returned no coaching (5 Dec 2026)

Root causes and rules: `docs/analysis-decisions.md`, section 5b. Checked through the normal page (choose file,
upload, wait, read the report, press the finding) at phone size, with no court marking and no point editing.

| Clip | Before | After |
|---|---|---|
| 8184336 red, wide | exchange found, no finding | general report: far pair one at the net (2.4 m) and one back (5.9 m) for 2.4 s; the button plays 00:20–00:24 |
| Silent ball-following clip | nothing analysed | exchange 00:03–00:13 found from the picture; near player about 5 m from the net for 5.5 s (plays 00:03–00:12); far pair split for 1.6 s |
| Same clip, "זה אני" on the near player, no partner | no finding | "נשארת באמצע המגרש", with what to try and a drill |
| 8088277 blue, wide | no finding | no finding, and the reason: the near pair was measured together 48 % of the time. Five people were seen; the one outside the court produced nothing |
| 8088267 vertical (engine only) | one finding | three; the hits after the point (25.0–27.2) stay unconfirmed and produce nothing |

Not fixed: the 8088277 vertical clip (players outside the window most of the time) still has no finding. A silent
clip from a fixed camera still has no supported exchange. No sample clip fails court calibration, so player
membership without a metric court was not built. The exchange on the red clip starts at 20.46 although the pair was
already split from about 18.5 on the frames, so the finding reports 2.4 s of a longer moment.

Tests: web 109 pass, mobile 19 pass, media service 49 pass.
