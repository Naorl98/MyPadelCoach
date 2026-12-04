# Automatic clip analysis: decisions and evidence

Branch `feat/vibora-analysis`. This record says what was decided, on what evidence, and what was tried and dropped.
Research behind it: `docs/research-iv/` (three reports) and `docs/research-input/` (the three source documents).

Every claim below is tagged with how it was established:

- **stage**: one pipeline stage run on a sample clip and compared with hand annotation.
- **local**: upload → report through the local Worker and a local media service, in a desktop browser.
- **deployed**: observed on the production Worker and the laptop media service.
- **reviewed**: a person-style check of frames against the claim (done by the agent on frame sheets, not by a coach).

## 1. What a replay clip is

Club replay systems keep a rolling buffer and cut a fixed window around the button press (commonly about 30 s). The
file carries no button timestamp, and the split between "before" and "after" is a venue setting
(`research-iv/03-replay-capture-and-products.md`). Consequences:

- The whole file is analysed. Nothing assumes the last seconds contain play.
- The player usually presses after the point they want, so the **last supported exchange** is shown first. When a
  later stretch has hits but is not supported, the report says so and still features the last supported one.
- An exchange that touches the first or last second of the file is labelled as cut off.
- Exchange boundaries are first hit to last hit. Playback adds 1.5 s before and 1.0 s after; the padding is never
  stored and never joins two exchanges.

## 2. Finding exchanges

**Decision.** Racket and wall hits are much louder than anything else on a padel court, including the neighbouring
court. Each audio onset gets a level: the peak of 10 ms energy rise above the clip's median, in dB. Hits at or above
18 dB count; 26 dB is a strong hit. A loudness curve over ±1.5 s finds dense stretches; silence longer than 3.5 s
splits them. An exchange runs from its first strong hit to its last, extended only through hits no more than 1.5 s
apart. It is **supported** when it has at least 3 hits, 2 of them strong, and a player of the filmed court is in view
for at least half of it. Otherwise it is **uncertain** with a reason. Code: `media-service/padelcv/exchanges.py`.

Timeline states: play, uncertain, pause, preparation (1.5 s before a supported exchange) and ball collection (one
player walks 6 m or more while the others stand).

**Removed.** The fallback that turned the whole file into one point when nothing was found. No exchange now means a
report that says "no exchange was found" and offers nothing invented.

**Evidence (stage, three annotated clips).** These clips are also the ones the thresholds were tuned on. No
held-out clip was available, so these numbers are development results, not validation.

| Clip | Annotated play | Before | After |
|---|---|---|---|
| 8184336 red, wide | 0–1.4 (cut), 19.2–24.3 | 0–4.5, 9–12, 17.75–23.25; 7.5 s of false play | 20.46–24.35 supported; 0–1.48 uncertain, cut at start; 0.1 s false play |
| 8088277 blue, wide | 19.4–23.0 | 18–23 | 17.89–23.0 (starts 1.5 s early) |
| 8088267 vertical | 0–13.0 (cut), 17.7–23.0 | 2.75–14.25, 16.75–22.5; 2.2 s false, start 2.75 s late | 0.61–13.89 (cut at start), 17.89–21.72; 25.04–27.2 uncertain; 0.9 s false |

No exchange was merged with another or split in two. The last supported exchange is featured in all three.

**Tried and dropped.**

| Cue | Result (AUC play vs not, blue / red / vertical) | Why dropped |
|---|---|---|
| Ball flights from small bright moving blobs | 0.44 / 0.68 / 0.56 | Glass reflections and the other court produce as many flights as play |
| Swing at the moment of a sound, from 10 Hz boxes | 0.61 / 0.49 / 0.72 | Boxes at 10 Hz do not resolve a swing |
| Both sides moving | 0.22 – 0.87 | Players also walk during pauses; unstable between clips |
| Hit strength relative to the clip's loudest | 0.78 / 0.67 / 0.69 | One very loud smash rescales the whole clip |
| **Hit level above the clip floor (kept)** | **0.89 / 1.00 / 0.67** | |

Known limits: a rally of one or two hits (an ace, a missed return) is reported as uncertain, although about a quarter
of professional rallies end within 4 s (`research-iv/02`). A neighbouring court with a louder rally than the filmed
one can still nominate a stretch; the player-in-view condition is the only guard. Learned ball tracking
(TrackNet-family) was not adopted: too slow on this CPU-only host and the usable weights are unlicensed or
non-commercial.

## 3. Whose court, and who is who

**Decision.** Four separate questions, answered separately:

1. *Court identity*: the calibrated court of the picture, or none.
2. *Membership*: a track is a player of the filmed court when its feet are inside the court (0.3 m margin) for 70 %
   of its samples and at least 1 s, or when it is a tall figure cut by the bottom of the frame (the near players in a
   ball-following vertical export). Under 40 % it is an outsider. In between it is undecided and never offered.
3. *Player*: fragments of member tracks are chained per side in time order (no overlap, at most 7 m/s between
   fragments). The two longest chains per side become `near1 near2 far1 far2`.
4. *Metric position*: used only where the court fit passed its hold-out check (section 4).

An empty slot stays empty. A neighbouring player never fills it. No face recognition is used anywhere; identity is
position and continuity only. Code: `media-service/padelcv/membership.py`.

**Picker.** The frame with the most players in view opens automatically. One tap marks "זה אני"; the other player on
that side is proposed as the partner and one more tap changes it. Opponents follow. The old per-fragment list is a
link ("תיקון ידני") and is never needed for a report. The general report needs no selection at all.

**Evidence (stage).** Blue wide: 8 tracks → 5 members, 3 outsiders, 4 players. Red wide: 11 tracks → 4 players. Vertical
8088267: 16 tracks → 7 members, 6 outsiders, 3 undecided, 4 players. Vertical 8088277: 4 players.

## 4. Which findings are issued without a person

A supported exchange is analysed with no confirmation. Only categories checked against frames are issued:
`team_depth_gap`, `team_net_pair`, `staggered_advance`, `net_pair`. Everything else still needs a person to confirm
the point. `AUTO_CONFIRM_POINTS` stays off; it is the older switch for the older movement check and is not used here.

Extra conditions, each from a concrete error found in review:

- **Far side.** The rebuilt outline fit placed the far pair "at the net" at 6.8–9.0 s of the vertical clip while
  frames show them on their service line, about 2 m off. Far-side findings are issued only when the fit is the
  model fit that passed hold-out, or a manual fit with at least 2 check points within 0.6 m. Otherwise the report
  says far-side distances were not checked.
- **Serve.** One up, one back in the first 2 s is the serve formation, not an error
  (`research-iv/01-padel-rules-and-coaching.md`). Not reported, unless the exchange is cut at the start.
- **Short gaps.** A depth gap under 3 s is worded as a moment to check, low confidence: the reviewed case
  (20.2–21.7 s, about 4.3 m and 7.5 m from the net) was real, but the deeper player was hitting an overhead, where
  one back is correct.

Pauses, ball collection and walking to the button produce no finding: findings exist only inside supported exchanges.

Gemini receives no video, frame or audio. Where it is enabled it rewords finished findings; identities and timestamps
are fixed by the engine and a local wording is used when it is off or fails.

## 5. Report

Order: featured exchange with one play button → clip timeline → what worked → what to improve → the rest. General and
personal reports are built from the same stored evidence; choosing or switching players recomputes on the Worker with
no video work. Reviewing an uncertain stretch is offered folded away, with the note that confirming does not
guarantee a finding. Old reports without the new fields render as before.

## 5a. Decisions from the first held-out clip (4 Dec 2026)

- **An empty sound track is no sound.** A track whose loudest sample is below −60 dB is treated as absent.
- **Without sound nothing is called play or pause.** Stretches where the window of a ball-following export travels
  (30 px/s or more, joined across 3.5 s) are offered as uncertain with the reason `no_sound`. On the two annotated
  ball-following clips the window also travels outside play (1–3.5 s and 16–19.4 s of 8088277, most of 8088267),
  so this cue is never used to support an exchange and is not used at all when there is sound.
- **A ball-following export is a window sliding over one fixed picture** (frame-to-frame scale change 0.03 %,
  rotation 0.03°). Its assembled view can be an off-centre piece of that picture, which the blind camera search
  does not cover. When the blind fit fails, the camera fitted on a steady part of the video is carried onto the
  assembled view and refined there; the same hold-out check decides. Lens distortion stays centred on the picture,
  so lines far from the steady part are off by up to about 10 px on this clip.
- **Court outline.** Two matching surface edges, or one edge when both independent landmarks agree. No stored
  result of the earlier clips changes verdict under this rule.

## 6. What the research could not settle

- No published evaluation of deciding court membership through glass.
- No independent accuracy figures for any commercial padel analyser; all require a fixed full-court camera.
- The 21 coaching videos in the source documents were read as transcripts or descriptions. None was watched.
- Side switching, Australian formation and lob responses are described in `research-iv/01` and are not implemented:
  they need ball position.
