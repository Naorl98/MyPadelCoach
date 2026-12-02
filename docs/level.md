# Player level ("חשב את הרמה שלי")

## The scale

MyPadelCoach shows a level from **1.0 to 7.0 in half steps**.

| Level | Band | Roughly |
|---|---|---|
| 1.0-1.5 | Beginner | Learning to keep the ball in play |
| 2.0-2.5 | Advanced beginner | Short slow rallies, avoids the glass |
| 3.0-3.5 | Intermediate | Steady medium-pace rallies, returns off the back glass, basic volley |
| 4.0-4.5 | Upper intermediate | Directional control, side glass and corner, bandeja, moves with the partner |
| 5.0-5.5 | Advanced | Uses the glass to attack, controls the net, plans points as a pair |
| 6.0-6.5 | Competitive | National-level tournament play |
| 7.0 | Professional | Tour level |

### Why this scale

There is no single official padel rating. The systems players actually meet fall into two groups:

- A **1.0-7.0 scale in half steps**, inherited from the tennis NTRP. Playtomic, the booking app most
  clubs use, rates players 0-7 and adjusts the number from match results. Matchi publishes a
  descriptive level table on the same kind of scale. National bodies and clubs publish self-rating
  tables in the same shape.
- **Other ranges** (the LTA's padel rating, some clubs' 1-10 charts). Converters exist between them,
  which shows the 1-7 form is the common reference they map to.

Choosing 1.0-7.0 means the number a player sees here is the same kind of number they see when they
book a match, and it can be compared with skill descriptions they already know. It is an estimate in
that family, **not** a Playtomic level or any federation's rating, and the app says so.

Sources consulted (2 December 2026):

- Playtomic, "How the Playtomic level system works":
  https://playerhelp.playtomic.com/hc/en-gb/articles/43310980754193-How-the-Playtomic-level-system-works
- LTA, "What is my padel rating?": https://www.lta.org.uk/advantage-home/my-game/what-is-my-padel-rating/
- Matchi level descriptions: https://www.matchi.se/levels
- Bounce padel rating converter: https://www.bounce.game/padel-rating-converter
- Playtomic blog, "Padel levels": https://playtomic.com/blog/padel-levels. This article's chart uses
  a 1-10 range that is inconsistent with the app's own 0-7 rating, so it was used only for the skill
  descriptions, not for the range.

## The questionnaire

Five questions, one per skill, five answers each: experience, consistency, glass play, net play, pair
coordination. The answers are behaviours a player can recognise ("I regularly return medium-pace
balls off the back glass"), ordered so that answer *i* describes level *i* (1.0, 2.0, 3.0, 4.0, 5.0).

Code: `web/src/shared/level.ts`.

- **Level** = mean of the five answer levels, **rounded down** to the half step. A self-assessment
  should not round a player up.
- **Capped at 5.0.** Levels above that are defined by competition results, which a questionnaire
  cannot establish.
- **Reasons**: the level each answer points to is shown per skill.
- **One practice priority**: the lowest-rated skill. On a tie, technique comes before experience
  (glass, net, pair, consistency, experience), because experience cannot be practised directly.
- **Reassessment**: every submission is stored as a new row in `level_assessments`; the latest is the
  current level. Earlier ones are kept.

## Video evidence

Video findings are **not** part of the level yet. The result therefore says "based on the
questionnaire only, 0 clips contributed". The reasons:

- The analysis measures positions and pair movement during confirmed play. It does not measure shot
  quality, consistency or glass play, so it cannot support most of the scale.
- The verified sample so far contains about 10 seconds of confirmed play (see `docs/results.md`).

Rules for when it is added, already reflected in the data model (`clips`, `bySkill`):

1. Show how many clips contributed and which skills each one supports.
2. Evidence can only **support** a skill that was actually measured. A finding that is missing, or a
   skill that could not be measured in a clip, never lowers the level.
3. The questionnaire remains the base; video can confirm or raise a single skill within the same cap.
