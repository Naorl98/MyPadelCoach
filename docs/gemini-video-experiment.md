# Experiment: direct video analysis with Gemini

**Status: run once on 27 Nov 2026, with the owner's approval for the wide clip only. Results are at the end.
The main result is that the ground truth below was wrong.**

The shipped Gemini feature only rewrites text the engine already produced. This experiment asks a
different question: given the video itself, does Gemini find the same things a human annotator found,
without inventing others?

## Before any upload

1. Explicit approval to send `pushit_clip_clip_8088277_original.mp4` (31 s) to the Gemini API.
2. Confirm the data terms of the key's tier: whether prompts and media may be used for product
   improvement, and how long uploads are retained. On an unpaid tier, treat the footage as usable by
   Google for training unless the terms say otherwise.
3. Decide what is sent. Default: the 910x512 playback transcode with audio removed — smaller than
   the original and enough for positions. Delete the uploaded file through the Files API after each
   run and record the deletion.

## Ground truth

The three findings from the manual annotation of the wide clip (`docs/results.md`), each with the
time window in which it is visible:

| # | Finding | What must be stated to count |
| --- | --- | --- |
| G1 | The selected player goes to the net while the partner stays back | who advanced, who stayed, a time inside the window |
| G2 | The player holds the net while both opponents are deep | player at net, both opponents back, a time inside the window |
| G3 | Both partners on the same half, leaving the other half open | which half is open, a time inside the window |

Also taken from the annotation: things that are **not** determinable from this clip (the ball's
position on most shots, shot types, who won the point). A claim about any of these is counted as an
invention.

## Conditions

- **A — video only.** The prompt names the selected player by a visual description and asks for at
  most five positional observations as JSON: `{claim, start_s, end_s, players, confidence, what_is_unsure}`.
- **B — video plus measured positions.** Same, plus the pipeline's 1 Hz court positions as text.
- **C — current product.** The CV pipeline and rule engine with no LLM (already measured: 3 of 3).

A and B are each run five times with the same prompt and settings, because answers vary between
runs. Same model for both; record the model id and date.

## Scoring

Scored by hand against the table above, blind to which condition produced the answer.

- **Recall:** how many of G1–G3 appear, with the time overlapping the annotated window. A right
  description at the wrong time does not count.
- **Inventions:** claims about ball position, shot type or outcome, and positional claims the video
  contradicts. Counted per run.
- **Identity errors:** a correct event attributed to the wrong player.
- **Stability:** in how many of the five runs each finding appears.
- **Cost and latency** per run.

## Decision rule

Direct video analysis is worth pursuing only if it finds at least two of the three findings in every
one of the five runs **and** produces no invention in at least four of them. Any run that states a
shot type or outcome as fact is recorded as a failure of the product rule "never invent", whatever
the recall. One clip can only rule the approach out or justify a larger test; it cannot validate it.

## Results (27 Nov 2026)

Run with `lab/gemini_video_experiment.py`. Sent: the 910x512 transcode with audio removed (6.6 MB),
inline in the request, sampled at 2 frames per second. No Files API upload, so there was nothing to
delete; Google's retention of request content under the key's terms was not confirmed. Requested
model `gemini-3.5-flash` (the API reported serving `gemini-3.6-flash`); `gemini-3.8-flash` was
overloaded all day. Ten of ten calls answered, in 8–50 s each, about 6–8 thousand tokens per call.
Raw answers are in `lab/out/gemini/` (git-ignored).

### The ground truth was wrong

Nine of ten answers described player A walking forward and back, and six said outright that A was
collecting a ball before play, with the partner serving at about 19–20 s. That contradicted the
annotation, so the frames were re-checked by hand. Gemini was right: 0–17 s is a pause in which A
picks up a ball near the net; B serves at about 20 s; B walks to the bench from about 25 s. G1–G3
describe real positions, but not positions during a point. See the corrected timeline in
`docs/results.md`; the product now requires a confirmed point before any tactical finding.

### Scores against G1–G3 as written

Scored by hand from a shuffled sheet. Blinding was weak: the scorer was the author of the annotation.

| | A: video only | B: video + positions |
| --- | --- | --- |
| G1 (A forward, partner back, inside the window) | 4 of 5 runs | 5 of 5 |
| G2 (opponents deep) | 0 of 5 | 0 of 5 |
| G3 (same half) | 0 of 5 | 0 of 5 |
| Said A was collecting a ball, not playing | 4 of 5 | 2 of 5 |
| Identified the serve at about 20 s | 5 of 5 | 1 of 5 |
| Runs with a claim the frames contradict | 1 | 2 (one names an opponent where it was the partner; one has the partner leaving the court at 20 s) |
| Outcome stated as fact | 0 | 0 |

By the decision rule as written, both conditions fail: no run found two of the three. That verdict
means little, because the rule assumed the annotation was right. The "serve" claims would have
counted as invented shot types; the frames confirm them.

### What this does and does not show

- On this one clip, video-only Gemini understood the situation (pause, ball pick-up, serve) better
  than the CV pipeline, which has no notion of whether a point is being played, and better than the
  first manual annotation.
- Adding the measured positions made the answers more like the rule engine's and worse at context:
  fewer runs noticed the pause or the serve.
- Its timings were coarse (several seconds), it never described the opponents, and three of ten
  runs contained a wrong claim, each stated with "high" confidence.
- One 31-second clip, one model, one prompt. This justifies a larger test; it validates nothing.

The practical lead is narrower than "let Gemini coach": use a video model to decide **whether and
when a point is being played**, which is exactly what the current pipeline gets wrong, and keep the
measured positions for the findings themselves.
