# Experiment: direct video analysis with Gemini (not run)

**Status: defined, not started. No footage has been sent to Google. Running it needs the owner's
explicit approval, because it uploads the supplied clip to an external provider.**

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
