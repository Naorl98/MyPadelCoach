# Research record

Scope: what the product may claim from video, and what coaching advice it attaches to each claim.
Written before the engine; `web/src/shared/coach/` implements exactly the rows marked **implemented**.

## 1. Rules that the geometry depends on

Source: International Padel Federation (FIP), *Regulations of the Padel Game* (court and play sections).

| Fact | Value | Used for |
|---|---|---|
| Court | 20 m × 10 m, enclosed | homography target |
| Net | divides the court at 10 m; 0.88 m at centre, up to 0.92 m at the posts | "distance from net" axis |
| Service lines | 6.95 m from the net on each side (3.05 m from the back wall) | calibration lines; back-zone threshold |
| Central service line | from net to service line | calibration line; left/right half |
| Back wall | 3 m solid/glass + mesh to 4 m | explains why the near back strip is often out of frame |
| Scoring / service | tennis scoring; underhand serve bouncing behind the service line, diagonal | **not** inferred: the pipeline does not detect serves or score |

Consequence for this product: positions are expressed only as *metres from the net* and *left/right half*,
which follow directly from the lines above. Nothing depends on knowing the score or who served.

## 2. Coaching principles used

These are widely taught positional principles (federation coaching material and mainstream padel
coaching curricula agree on them). They are stated here in the cautious form the product uses.
They were **not** reviewed by a certified coach for this project; that review is a listed limitation.

1. **The pair moves as a unit.** Partners go up and come back together, keeping roughly the same
   depth; a front/back split leaves a diagonal gap.
2. **Net position is the attacking position; the back is the defensive position.** Holding the net
   is advantageous mainly while the opponents are kept deep.
3. **Each partner covers their half**; when both drift to one side, the other half is open unless
   one of them is deliberately poaching or covering the middle.
4. **After a lob over the net pair, both retreat together** rather than one player alone.
5. **Outcome is not evidence.** A good decision can lose the point and a poor one can win it.

## 3. Reference table

Columns as required: observable pattern | evidence required | common confounders | defensible
conclusion | practical adjustment | drill.

| Observable pattern | Evidence required | Common confounders | Defensible conclusion | Practical adjustment | Drill | Status |
|---|---|---|---|---|---|---|
| One partner at the net, the other ≥3 m deeper for ≥1 s (staggered pair) | Valid court calibration; both partners tracked ≥50 % of the point; feet visible | Deliberate formation after a chiquita/lob; partner pinned by a ball at the back; calibration error near the far baseline | "You were at different depths for N s; a diagonal gap was open." Not: "this lost the point." | Go up only when your partner can follow; call "up"/"stay" | Pair shadow "up–back" on the coach's call | **implemented** |
| Both partners on the same half for ≥1 s | Calibration; both tracked; lateral position of both | Covering a cross-court ball; poach; switch in progress | "Both of you were on the right/left half for N s; the other half was uncovered." | Return to your own half right after the shot, or call "switch" | "Push and switch" feed drill | **implemented** |
| Both partners advance within 1 s of each other | Calibration; both tracked | Short clip starting mid-advance | "You went up together." (positive) | Keep the trigger: go on the same ball | — | **implemented** |
| Both partners inside ~4.5 m of the net for ≥1.5 s | Calibration; both tracked | Far-side players are small: depth error grows | "You held the net as a pair for N s." (positive) | Conditions for repeating: both arrive together | — | **implemented** |
| Player takes the net while both opponents are ≥6.5 m back | Calibration; player + both opponents tracked | Opponents may be back because *they* just lobbed | "You went up while both opponents were deep." (positive, medium confidence) | Repeat after a ball that pushes them back | — | **implemented** |
| One partner retreats ≥3 m alone / both retreat together | Calibration; both tracked; near back strip visible | Near back 2–3 m out of frame on wall cameras → retreat end not measurable | "You/your partner went back alone" or "you went back together" | Call "back" and retreat as a pair | Lob-recovery pair drill | **implemented** |
| Slow recovery to position after a shot | Shot time **and** who hit; calibration | Audio onsets do not say who hit; echoes | Not concluded today (hitter unknown) | — | — | not implemented: needs hitter attribution |
| Shot selection (lob vs. volley, bandeja vs. smash) | Ball trajectory + pose at contact | Ball is small, fast, occluded by glass reflections | **Never stated** | — | — | suppressed |
| Technique (grip, preparation, contact point) | Close-up, high frame rate, visible limbs | Wide court cameras: player ≈ 60–150 px tall | **Never stated** on wide footage | — | — | suppressed (pose gated off) |
| Who won the point / error type | Ball + bounce + score | — | **Never stated**; the user tells us "good play"/"bad play" | — | — | suppressed |

## 4. How the user's label is used

* **Bad play**: the engine does not look for "the mistake at the end". It reports positional
  findings from the whole point and, for each, how many hits (audio onsets) happened *after* it —
  so an early decision several shots before the end is surfaced, with the explicit note that the
  link to the outcome is not proven.
* **Good play**: positives first, each with the conditions that made it work, so it can be repeated.
* **Open**: strongest positive plus the most practical adjustment.

## 5. Approaches compared

| | Multimodal LLM on frames/video | Dedicated CV pipeline | Hybrid (chosen) |
|---|---|---|---|
| Player positions in metres | Unreliable: in this project a careful frame-by-frame visual read misjudged player depth twice (see `results.md`) | Measured: homography reprojection ≈3 px on the sample | CV measures |
| Timestamps | Approximate; drifts on long video | Exact (constant 30 fps timeline) | CV |
| Ball / shot type | Plausible-sounding but unverifiable; high risk of invention | Not reliable on this footage either (classical detector: 1.7 % coverage) | Suppressed until a detector passes evaluation |
| Natural language | Strong | Templates | Templates are the source of truth; LLM may only rephrase them |
| Cost per full match | High (hours of video tokens) | CPU time only | CPU + a few hundred text tokens |
| Privacy | Footage leaves the system | Footage stays | **No footage leaves**; only finding text if the optional polish is enabled |
| Failure mode | Confident fabrication | Missing findings | Missing findings; LLM failure → built-in text |

Decision: hybrid. The LLM never sees video and cannot add facts: its output is rejected if any
number changes, and it is optional (`web/src/worker/llm.ts`, tests in `web/test/llm.test.ts`).

## 6. Capability matrix by camera condition

"Yes" = implemented and exercised; "gated" = implemented, and automatically suppressed when its
evidence check fails; "no" = not attempted. Only the first and fourth rows were exercised on real
footage (the two sample clips); the others follow from the gating logic and are **untested on real
footage**.

| Condition | Player detection + tracking | Court calibration | Positional findings | Pair coordination | Ball / shots | Technique |
|---|---|---|---|---|---|---|
| Fixed wide (back-wall court camera) | Yes — tested | Yes, automatic — tested | Yes — tested | Yes — tested | no (suppressed) | no |
| Side angle, fixed | Yes (untested) | Automatic may fail (line order assumed from behind the baseline); falls back to "no calibration" | gated | gated | no | no |
| Handheld / panning | Yes, fragmented (untested) | Per static segment only; moving spans have none | gated: only inside static spans | gated | no | no |
| Vertical crop / AI auto-follow export (sliding crop of a fixed camera) | Yes, fragmented; nobody outside the crop — tested | Calibrated on the rebuilt fixed view — tested on two clips | measured while the player is inside the crop — tested | pair findings when both are inside the crop — one finding verified | no | no |
| Poor light | Degrades (untested) | Line mask needs white-on-colour contrast; likely fails | gated | gated | no | no |
| Glass reflections | Reflected people can be detected; filtered only by on-court position (needs calibration) | Unaffected in the sample | Yes if calibrated | Yes if calibrated | no | no |
