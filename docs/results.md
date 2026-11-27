# Results on the two sample clips

Both clips are private and git-ignored (`sample-videos/`). Nothing derived from them is committed.
All numbers below were measured on the development laptop (CPU only) on 2026-11-27.

## The clips

| | Wide original | Vertical "AI" export |
|---|---|---|
| Size / rate | 910×512, constant 30 fps, 932 frames, 31.07 s | 512×682 portrait, 930 frames, ≈30 fps, 31.0 s |
| Audio | mono AAC 44.1 kHz | mono AAC |
| Rotation metadata | none | none |
| Camera | fixed, behind one back wall | same court and camera, cropped ≈1.33× and continuously re-framed |

The two files are **not** the same moment: audio cross-correlation and visual registration found no
consistent time offset. They are treated as two independent examples.

## Wide original — manual annotation (ground truth used)

Neutral ids. Near pair: **A** (plain black shirt, left) and **B** (striped shirt, right). Far pair:
**C** (left) and **D** (right).

* Rally: first audible hit ≈2.0 s, last ≈22.4 s.
* A moves from the back to the net early in the rally and plays a low volley at ≈7.7–7.9 s
  (audio onset at 7.86 s).
* B stays near the back for most of that time, then chases a ball to the back-right corner and
  leaves the frame at ≈20.2–20.6 s.
* The near back strip is not visible: the floor is visible only up to ≈17.7 m of the 20 m.

## Wide original — what the pipeline measured

| Step | Result |
|---|---|
| Camera motion | 1 segment, static 98 % of the clip |
| Court calibration (automatic) | homography + one radial term; reprojection error 3.0 px; 93 % line support; net centre predicted at 166 px vs ≈161 px observed; near service line 437.7 px vs 437.5 px |
| Player tracking | A = track 2 (0–31 s). B = track 1 (0–20 s) **and** track 11 (26–31 s). C = track 4, D = track 3. Three more tracks are bystanders / off-court (on-court fraction ≤ 0.03) |
| Audio onsets | matched the visually confirmed hits within ≈0.1 s |
| Point proposal | one point, 0.48–24.4 s (rally audible 2.0–22.4 s) |
| Ball | classical colour+motion detector: unusable (338 noisy tracks; 1.7 % coverage after tightening). No ball output is used |

Report for "me" = A, partner = B (bad-play mode):

| Finding | Interval | Confidence | Agrees with manual annotation? |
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
