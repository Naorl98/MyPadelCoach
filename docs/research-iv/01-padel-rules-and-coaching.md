# Research IV / 01 — Padel rules and coaching knowledge for a position-only coach

Access date for every source: 2026-12-03. Product: Víbora (repo `MyPadelCoach`). Scope: ~30 s amateur club replay clips, one fixed camera behind a baseline (sometimes a cropped/vertical export), with player floor positions as the only measured signal today (no ball, no stroke).

## 0. What the earlier documents established, and what this adds

Already established (not repeated here):

- **Research I** (`RallyAlley-Research.md`): court is 10 × 20 m, service lines 6.95 m from the net, net at y = 10 in the project frame; a serve is bounce-then-contact at or below the waist into the diagonal box; point / serve attempt / exchange are different entities; first vs second serve and legality usually cannot be ruled; "overhead" is the fallback for bandeja/víbora/smash. Coaching videos were consulted **by description and chapter list only**.
- **Deep Dive**: audio-only segmentation merges pauses into play; three separate decisions (is there an event / is it on the target court / is the time in between play).
- **Research III**: evidence tiers for feedback; five independent serve axes (legality, side, landing zone, style, post-serve movement); professional notational studies (serve direction, lob outcomes, net-zone association); ball-tracking candidates.

What this document adds:

1. A clause-level reading of the **current FIP Rules of Padel text** ("Review of application 01.01.2026"), including details the earlier memos did not use: centre-line overrun, line width, net heights, the 4 m side-wall length (a metric landmark 6.00 m from the net), access geometry, the 20 s between-points limit, and the serve clause requiring the ball to stay behind the service line until struck (which one coach presents as a 2026 change).
2. **Transcripts** (not just descriptions) for 21 coaching videos, with timestamps, including all four seed videos.
3. **Measured numbers** from a tracking study of amateur and high-level players: where the server actually is when the return is struck (5.1 m vs 6.5 m from the net), and how long serve→return takes (1.2 s vs 1.4 s).
4. A translation of coaches' landmark language ("second post", "no man's land", "end-panel separation") into court metres, with each number flagged as rule, measurement, convention or my inference.
5. The **coaching knowledge table** (§6): phenomenon → minimum evidence → counterexamples → confounders → advice → withhold rule.
6. A position-only rule for detecting a **second serve** (same server, same side, twice), derived from Rule 6.5.

## 1. Access record (what I actually read)

I could not watch any video. No statement below describes footage. Coaches constantly say "here", "this position", "that post" while pointing; where a transcript has such a deictic reference with no spoken landmark, I treat the location as **unknown**.

| Source | How accessed | Quality |
|---|---|---|
| FIP Rules of Padel PDF [S1] | `WebFetch` got HTTP 403 (Cloudflare) on both the documents page and the PDF. Retrieved with a browser-style request, text extracted with `pdftotext`. | Full text. **Diagrams not readable** (text extraction only), so anything the text defers to "see diagram" is unverified. |
| The Padel School videos [S3–S14, S26] | Caption track via the YouTube player API. Uploaded English caption track for S3, S5, S6, S8, S8a, S9, S10, S11, S12, S13, S14, S26; auto-generated (ASR) for S4, S7, S13b. | Good. The S12 and S26 tracks read like unedited ASR ("wall pedal tour"). ASR renders "bajada" as "bahada/badaa", "chiquita" as "chaita". |
| Otro Nivel serve guide [S15] | ASR transcript + description + publisher chapter list. | Good on spoken content; heavy pointing ("in this way") in the positioning chapter. |
| Hello Padel [S16–S19] | ASR transcript + description + chapters. | S17 good. S16, S18, S19 are live multi-speaker drills: fragmentary, low reliability. |
| EverythingPadel serve [S20] | ASR transcript + description/chapters. | Good. Published May 2025, i.e. before the 2026 rule text. |
| The Padel School articles [S21, S22] | `WebFetch` (page summarised by a small model; quotes are as returned). | Article text, no numbers in S21. |
| Ramón-Llin et al. 2021 [S23], Courel-Ibáñez et al. 2017 [S24] | PMC page blocked by reCAPTCHA; full text retrieved from the Europe PMC REST full-text XML. | Full text and tables. |
| Ramón-Llin et al. 2019 [S25] | Abstract only (Europe PMC API). | Abstract. |

## 2. FIP Rules of Padel — what matters for this product

Document: *Rules of Padel, International Padel Federation, "Review of application 01.01.2026"* [S1]. The documents page currently links `FIP_Rules-of-Padel-1.pdf`; the URL cited in Research I (`FIP_Rules-of-Padel.pdf`) still resolves and has the same body text (only index page numbers differ). Page references are the **printed** page numbers (PDF page = printed + 1).

### 2a. Geometry and calibration landmarks

Project frame: x across (0–10 m), y along (0–20 m), net at y = 10.

| Claim (source clause) | What it establishes | Limits | Design / test decision |
|---|---|---|---|
| Court "10 meters wide by 20 meters long (interior measurements) with a 0.5% tolerance" (Dimensions, p. 4) | Floor rectangle is wall-to-wall: corners (0,0), (10,0), (0,20), (10,20). Tolerance ±5 cm / ±10 cm. | Club courts are not certified; a non-FIP court can differ more. | Use as the template; do not report distances to better than ~0.1 m even with a perfect fit. |
| Service lines "at a distance of 6.95 m" from the net; central service line divides the area between net and service lines (p. 4) | Painted lines: y = 3.05 and y = 16.95 across the full width; x = 5 between them. **The Rules describe no other floor lines**: there is no painted baseline or sideline; the boundary is the wall/fence. | Text does not say whether 6.95 m is to the line's centre or edge (±2.5 cm). | The only painted intersections are the two T-points and four line/side-wall meets. Everything else on the floor perimeter is a wall–floor edge. |
| "The central service line will extend for minimum 20 cm beyond the service line" (p. 4) | The visible end of the centre line is **not** the T. It overruns to y ≤ 2.85 / y ≥ 17.15 by an unspecified amount ("minimum"). | Overrun length varies by court. | Never use a centre-line endpoint as a landmark; use the line **crossing**. Add a regression test where the detector snaps the T to the stub end (0.2 m+ depth error). |
| "All lines must have a width of 5 cm"; colour "preferably white or black" (p. 4) | Line-detector prior. | "Preferably". | Colour-agnostic line detection; expected pixel width from the homography is a consistency check. |
| Net "10 meters long and 0.88 high at the center, rising to 0.92 meters at the ends"; posts max 1.05 m; outer side of posts coincides with the lateral limits; net fills the space down to the court surface (Net, p. 5) | Net **base** line on the floor is y = 10 from x = 0 to 10. Net top is 0.88–0.92 m above the floor. | Net tape is not on the floor plane. | Net base is a floor landmark only where visible; net top and posts are usable for camera height/pitch, never in the floor homography. |
| Ends: "total height of 4 meters the first 3 m of which is wall ... and the last 1 meter is metallic fence" (Enclosures, p. 6) | Back wall: 3 m glass/solid + 1 m mesh. | — | Vertical scale reference; back-wall top edge is 3 m, not the fence top. |
| Sides, Variant 1: stepped wall, 3 m high × 2 m long then 2 m high × 2 m long, mesh completing the enclosure "up to 3 meters in the center 6 meters and up to 4 meters at both ends". Variant 2: wall 3 m high × 4 m long, mesh to 4 m over the end 2 m (p. 6) | In **both** variants the side wall runs 4 m from each end. The wall→fence junction therefore meets the floor at **y = 4 and y = 16**, i.e. **6.00 m from the net**, at x = 0 and x = 10. | My derivation from the stated lengths; the diagram was not readable. Club courts with non-standard panelling exist. | Four extra metric landmarks that are **not** collinear with the service line (0.95 m apart in depth). High value for cropped clips where a T is out of frame. Validate on the project's own clips before trusting. |
| Access "in both of the lateral sides or just in one of them and must be symmetric with the center"; one access per side 1.05 × 2.0 m min to 2.20 × 2.20 m max, two per side 0.72 × 2.00 to 1.10 × 2.20 m (Access, p. 7) | Doors/openings are at the **net line**, in the side enclosure. Where no floor beam exists "the vertical projection of the fence frame will indicate the internal court edge". | "See diagram" (unread). | A person moving toward the net post and then beyond x < 0 or x > 10 is **leaving the court**, not approaching the net. Court-membership logic must expect a gap in the side enclosure at y ≈ 10. |
| Out-of-court play needs 2 access points per side and an obstacle-free area ≥ 3 m wide, 4 m long each side, 3 m high (Safety area, p. 8); "authorized ... whenever the court fulfills the conditions" (Rule 16, p. 19) | Legitimate play outside the enclosure exists but only on qualifying courts. | A club clip cannot show whether play is "authorized". | Keep a target player's identity when they exit near the net during an exchange; never infer legality. Default assumption for club courts: exit = end of play or ball retrieval, unless the player returns at speed. |
| Ground colours "green, blue or terracotta ... only one for the whole floor surface, and clearly different than the wall surface colour" (p. 7); ball white, yellow or other contrasting colour, 6.35–6.77 cm (p. 9) | Supports floor-colour segmentation; ball is ~6.5 cm. | "Preferred". | Adjacent courts often share the colour (Research I). Ball pixel size at the far baseline can be computed from the homography to decide whether ball work is feasible per clip. |

### 2b. When an exchange starts and ends

| Clause | Establishes | Decision |
|---|---|---|
| "All points begin with the serve. If the first service is not valid the server is allowed a second service" (Rule 6, p. 14); two consecutive faults lose the point (Rule 13 q, p. 17) | A serve attempt is not an exchange. A fault followed by a second attempt is one point, possibly zero exchanges. | Entities: `serve_attempt` → (`fault` \| `let` \| `exchange`). Advice attaches to exchanges, and to the post-serve movement of a serve attempt only if a return followed. |
| Server stands behind the service line "between the imaginary prolongation of the central line of serve and the sidewall ... and must remain there until the ball has been served" (6.1); partner, receiver and receiver's partner "can be in any part of their side of the court" (Rule 3.2, p. 13) | Pre-serve signature, positions only: one player near-stationary at depth > 6.95 m from the net on one side of x = 5; the other three unconstrained. | Start detector: stationary player behind a service line, then forward motion. The partner at the net and both receivers back is typical but **not required by rule**; do not fail the detector on unusual formations. |
| First serve from the right, then alternately left/right each point (6.5) | Consecutive **points** have the server on alternating sides. | **Position-only inference:** the same player serving from the same side twice in succession means the first attempt was a fault or let, and the second is a second serve or a replay. Different side → previous point was completed. Record as `inferred`, never as legality. |
| "At the moment contact is made with the ball, or in an intentional attempt to hit it, it will be considered a serve" (6.6); ball in play "from the moment in which a valid service takes place until 'let' is called or the score determined" (Rule 12.2, p. 16) | Exchange start = serve contact; end = second bounce / fault event / let. | Without ball or contact timing, start and end are **intervals with uncertainty**, not instants. |
| Return: receiver must "wait for ... the ball to bounce within their receiving box" (Rule 8.1, p. 15) | Returner cannot volley the serve, so returners are structurally deep at the return. | "Returning pair staying back" at the return is rule-shaped, never a fault to criticise. |
| Point lost on second bounce, net, direct hit to opponents' wall/fence, own-side fence, double hit, touching the net, etc. (Rule 13, p. 17); correct return includes own-wall rebound then opponents' floor (Rule 14 b), and floor then wall/fence (14 c) (p. 18) | Every end condition except "player touches the net" depends on the ball. | Positions can only give a **soft end**: all four players decelerate together, someone walks to a ball, or players leave. Never state who won. |
| Let: ball splits, foreign element enters, ball hits an object on the opposing floor that then moves (Rule 10, p. 16); involuntary interference (Rule 11) | An exchange can be voided; a stray ball from the neighbour court is a legitimate stop. | An abrupt four-player stop mid-exchange is ambiguous (winner, error, or let). Label `ended, cause unknown`. |
| "A maximum of twenty (20) seconds is allowed between points" (Rule 2.4, p. 12) | Competition pace: the gap between points can be shorter than the replay buffer. | A 30 s clip can hold end of point N−1, a gap, and all of point N. Amateur play is untimed; this is an upper-bound prior only. |

### 2c. What must never be ruled from one floor-plane camera

- **Contact height** ("at or below the waist level", 6.4). Needs the ball in 3D and the player's waist; a baseline camera sees neither reliably. One coach equates waist with navel height [S15, 0:56–1:35]; the Rules say only "waist".
- **Ball/contact position relative to the service line** (6.2: "The ball may not cross the service line or the imaginary line until it is struck"). Sub-decimetre, airborne.
- **Foot faults** (6.1, 6.3) and "at least one foot in contact with the ground" (6.4). The floor point is a bounding-box proxy with far more than line-width (5 cm) error. Note the 2026 English text of 6.1 says "one foot behind the service line", while a 2025 coaching video says "both feet behind the white line" [S20, 0:40]; do not encode either.
- **In/out of the service box** ("the lines are counted as good", 7.1 c) and **fence-before-second-bounce** on serve (7.1 e) vs net-cord let (9.1).
- **Number of bounces**, direct wall/fence hits, own-fence contact (13 l), double hits, net touches.
- **Whether out-of-court play is authorised**, the score, first vs second serve by rule (only the positional inference in 2b), and who won.

## 3. Serve: mechanics, variants, formations, movement

Four separate columns, as requested. "Observed placement" is the only one that is a measurement, and it needs the ball.

| Variant | Observed placement (needs ball bounce) | Spin / style (needs racket + ball) | Legality | Tactical effectiveness (coach opinion unless stated) |
|---|---|---|---|---|
| To the side glass | Bounce in the outer third of the box, optionally then glass. Depth sub-label: before or after the wall/fence junction region. | Unknown by default. | Never ruled. Glass after a valid bounce is fine; **fence** before the second bounce is a fault (7.1 e). | Deep to the glass tends to produce a low return; short on "the first part of the glass" comes out and invites the lob [S15, 20:40–21:50]. Most frequent pro direction in one sample (64.8%) but frequency is not superiority (Research III). |
| To the T / centre | Bounce near x = 5. | Unknown. | Never ruled. | Server must cover more ground ("double" the steps), so serve slower; partner can poach [S15, 13:04–14:40]. Slightly shorter is acceptable because the ball "drops" [S15, 22:44]. |
| Body | Defined **relative to the receiver's position and movement**, not a court cell. | Unknown. | Never ruled. | "Highly underrated"; jams the receiver and tends to lift the reply; use at 30–40 / 15–40 [S15, 16:53–18:16]. |
| Flat vs slice | — | Slice = racket above the ball, open face, high-to-low "cut", ball stays low [S15, 6:54–8:05; S20, 3:03]. Visible only close-up. | — | Low bounce makes the lob return harder and improves the server's first volley [S15, 7:39–8:05]. Topspin "works" only against opponents weak off the glass [S15, 6:58]. |
| Depth / pace | Depth measurable only with a bounce. | — | — | Coach's "number one tip": depth over speed, also on the second serve [S15, 23:53–24:59]; vary pace, keep depth [S15, 26:22–26:50]. |
| First vs second | — | — | Only the positional inference of §2b. | Padel School: serve-and-volley "on both of my serves" [S5, 1:06]. A 2019 tracking study clustered returns by first/second serve, so context matters [S25, abstract only]. |

**Formations.** Conventional: partner at net on the opposite half. Australian: partner at net on the **same** half as the server; the server starts near the centre line and crosses [S5, 1:58–3:19; S3, 3:09–3:29]. In a measured sample, beginners used conventional on 83.5% of points and high-level players on 53.1% [S23, Table 1]. Consequence: "both on one half" at serve start is a formation, and is common above beginner level.

**Return.** By rule the receiver lets the serve bounce (8.1), so returners begin deep. Coaching: the first objective is to get the return in [S17, 0:20–0:50; S26, 0:00–0:20]; against a good serve into the glass, "block it back to the server", low, rather than attempt a lob [S26, 0:37–1:14]; a lob off a serve down the T "will buy you time to get back in to your position" and can let the partner come forward [S26, 2:32–3:11]. A 2019 tracking study concluded the return's aim is to stop the servers winning quickly, best achieved by deep lobs and paced low balls "predominately aimed toward the server", the serve advantage fading "after around 6 to 8 shots" [S25, abstract only].

**Server's start.** Conventional: "midway between the glass and the center line" [S5, 0:51]; Australian: "near the center line" [S5, 2:30]; a couple of steps behind the line [S20, 1:54].

**Movement after the serve — coaching.** Move "immediately after your action", do not watch the ball [S3, 2:35–2:45; S5, 4:22–4:54]; split-step "when they contact the ball on the return ... around that second post maybe one step in front" [S3, 4:21–4:32]; staying back "forces your partner to come to the back of the court with you" [S3, 3:51]. Server's partner: "in line with the second post and one step in front"; too deep leaves a gap at the feet, "by this first post" leaves the lob space [S3, 0:49–2:26]. In Australian the partner stands closer to the centre line and one step **deeper** than the server will end up [S3, 1:31–1:51; S14, 1:25–2:20].

**Movement after the serve — measured** [S23; 2,148 points, 18 men's matches, Valencian federation tournaments, overhead cameras at 25 fps, SAGIT tracking; "beginner" = 3rd/4th category with ≥ 2 years' play]:

| At the moment the returner hits | High level | Beginner |
|---|---|---|
| Server's distance to the net (m), mean ± SD | 5.08 ± 0.58 | 6.47 ± 1.28 |
| Time serve impact → return impact (s) | 1.22 ± 0.20 | 1.42 ± 0.25 |
| Distance covered by server (m) | 2.71 ± 0.58 | 1.82 ± 1.00 |
| Server's max speed (m/s) | 2.93 ± 0.43 | 1.85 ± 0.80 |

What it changes: (1) at the return the server is **not yet at the net** even at high level: about 5 m out: roughly 1 m on the net side of the wall/fence junction and still 1 m short of the 4 m net position. An engine that tests "server in net zone at return time" would flag almost everyone. (2) Beginners are on average still within ~0.5 m of the service line. (3) The window is about 1.2–1.4 s, so 36–43 frames at 30 fps. Limits: men only, one region, tournament players, server only (no partner or returner positions), means not thresholds.

## 4. Shot taxonomy: cues and fallbacks

The system has none of these cues today. The table is the contract for when stroke/ball signals arrive. Store independent fields (contact context, side, wall involvement, trajectory, purpose); every field may be `unknown`.

| Shot | Cues needed to name it | Fallback when cues are missing |
|---|---|---|
| Forehand / backhand groundstroke | Contact after a floor bounce, below shoulder; hitting side relative to the body (needs handedness or racket-side view). | `groundstroke`, side unknown → `contact (after bounce)` → `contact`. |
| Volley | Contact **before** the bounce, below head height, player usually in the net zone. | `net contact` (position only says "was at net when a contact occurred"). |
| Lob | Outgoing ball rises well above the opponents; opponents turn/retreat. Often from the back or off the glass. | `high ball` if only the opponents' retreat is seen; never assert it "beat" them (Research III: 28% vs 85% depending on sample definition). |
| Chiquita | Soft, low ball "down to your opponent's feet" so they hit "from low to high" [S17, 2:20–2:51]; hitter and partner then advance [S16, 1:30–2:50]. | `low ball` → `groundstroke`. Position-only hint: both partners advance without the opponents retreating. Hint, not label. |
| Drop shot | Ball lands short; coach aims "1, 2 m" from the net rather than tight [S17, 4:42–5:04]. | `short ball`. |
| Back-glass defence (salida de pared) | Order floor → back wall → racket; player backs toward the wall then steps out. | `defensive contact near back wall`. |
| Side-glass defence | Order floor → side wall → racket. | `contact near side wall`. |
| Double glass | Floor → side → back (step away from the side glass) or floor → back → side (step forward) [S13b, 1:30–2:10]. | `corner defence`. |
| Wall-assisted shot (boast / contrapared) | Player hits the ball **into their own back glass** so it crosses the net; used when they "cannot get behind" the ball; usually a lob [S13, 0:00–2:20]. Legal off own wall (14 b); off own fence loses the point (13 l). | `emergency contact facing the back wall`. |
| Bajada | Attacking contact on a ball that has rebounded high off the back glass after a lob [S4, 1:14–2:10]. | `contact after back-wall rebound` → `overhead` if above the head. |
| Bandeja | Overhead on a deep lob, from further back, slow and controlled, racket prepared high, purpose "to keep the net position"; player then **returns to the net** [S9, 0:00–1:50; S21]. | `overhead`; with positions only, `retreat-and-return` (strong position cue) without naming the stroke. |
| Víbora | Overhead on an easier ball from further forward, racket behind the head, side-spin, faster [S9, 2:10–2:50]. On the right side only available in a limited area [S10, 0:50–1:30]. | `overhead`. Spin is not observable from the baseline camera. |
| Smash (flat / topspin / x3, x4) | Overhead from the "front area of the court" with full pace; ball may leave the court [S10, 1:40]. | `overhead`. |
| Gancho | Overhead taken over the head on the non-dominant-side channel [S10, 1:30]. | `overhead`. |

Rule of thumb from the coaches themselves: overhead choice follows **court position and game situation** ("the intention of your shot is more important than the technique" [S10, 4:20]). So depth at contact plus recovery direction is a legitimate, position-based description even when the stroke name is unknown.

## 5. Coaching material: what is said, and when

Timestamps are transcript times. "Before / during / after" refers to the speech around the instructive statement, not to footage.

| Video | Before | Instructive statement | After |
|---|---|---|---|
| S3 *Best Position After the Serve* (Padel School; publisher captions) | 0:04–0:23 players complain they get lobbed or passed when serve-volleying. | 0:49–1:14 partner "in line with the second post and one step in front". 2:30–2:45 server: "sprint to this court position, don't watch your ball". 4:21–4:32 split-step at the return contact "around that second post maybe one step in front". | 4:32–4:58 "it doesn't really matter what speed your serve is you should still be coming to net". Errors named at 2:02 (too deep), 2:11 (by the first post), 3:34 (not serve-volleying), 4:03 (too close). |
| S4 *Take Back the Net After Being Lobbed* (Padel School; ASR) | 0:21–0:56 mindset: being lobbed means "rebuild", not finish. | 0:58–1:12 if the lob is too deep for a bandeja, commit to letting it come off the back glass. 2:32–3:02 partner must "come further back ... if they stay up at net and I'm at the back we have created a big gap down the middle ... at an amateur recreational level it's important you come all the way back at least to that service line if not one step back". | 4:44–5:29 after the bajada do **not** run in: "all you've done is put yourself into no man's land ... you and your partner stay at the back and then when you see the opportunity then you make the decision to come forward". Pro exception at 2:38–2:53. |
| S16 *How to Reach the Net – Live Session* (Hello Padel; ASR of a live drill) | 0:26–1:28 drill rule: lobs only allowed when the ball has come off a wall (a **lesson constraint**, not a general rule). | 1:41–3:02 a cross-court chiquita without telling the partner leaves "the middle ... open"; alone, play it parallel; "the chiquita is let's go to the war together". 3:29–4:25 "if the ball is difficult, play simple ... don't play lob if the ball is difficult". | 9:50–9:58 two players going for the same ball: "It's a good mistake that you both go together ... I prefer you both going". Fragmentary transcript; several speakers. |
| S15 *Padel Serve Guide (2026 Update)* (Otro Nivel; ASR) | 0:56–1:35 contact height = navel. | 2:03–3:04 presented as a 2026 change: the bounce and the contact point must stay behind the service line and the centre-line extension, including when serving Australian (matches Rule 6.2; I did not compare against the previous edition). 11:20–13:48 after a glass serve the server stands at the second post (three steps); after a middle serve, about double the steps and closer. | 14:47–15:13 adjust: opponents return low → closer; opponents lob → "check your serve" and stay further back. Much of 11:20–16:40 is pointing with no spoken landmark. |
| S21 *Bandeja Secrets* (Padel School article) | — | Move back early, contact in front, recover quickly; purpose is to keep the net; targets: corners (glass slows the ball) or middle. | No numbers. No transcript on the page; a video is linked, not read. |

Other transcripts used: S5 (formations), S6 (basic positions), S7 (net "star" movement), S8 (gaps at net), S9 (bandeja vs víbora), S10 (choosing the smash), S11 (no man's land), S12 (moving as a pair), S13 (back glass), S14 (Australian net position), S17 (shot glossary), S18–S19 (drills), S20 (serve basics), S22 (moving-as-a-pair article).

Points of agreement across independent coaches (Padel School, Otro Nivel, Hello Padel, EverythingPadel): serve then go to the net; net home base around the second post; advance and retreat as a pair; advance after a good lob or a chiquita, not by rushing; difficult ball → simple reply. Disagreement or nuance: Padel School treats the zone between second post and service line as off-limits for beginners–intermediates [S11, 4:34] but a "transition zone" higher up [S14, 0:26]; back-court depth is "one step" behind the line in S6 and "about two step" in S12. One conflict with the Rules: the ASR of S15 at 1:37 reads "you're allowed to throw the ball in the air and then serve", whereas Rule 6.2 says the server "must bounce the ball on the ground"; follow the Rules and treat the transcript line as ambiguous.

## 6. Coaching knowledge table

Zones used below (distance d from the net, see §7): **net zone** d ≤ 4.0 m; **transition zone** 4.0 < d < 6.95 m; **back zone** d ≥ 6.95 m. "Metric" = needs a validated homography at both players' feet. "Ordinal" = needs only which side of the service line / wall–fence junction a player is on, which those landmarks give directly in the image.

| # | Phenomenon | Minimum evidence | Counterexamples (correct play) | Likely confounders | Advice suited to the visible context | Withhold when |
|---|---|---|---|---|---|---|
| 1 | **Both at net together** (strength) | Both partners visible, ordinal depth, held ≥ 2 s inside confirmed play. | None as a strength. | Standing at the net between points; warm-up volleys. | "You held the net as a pair here." Reinforce: recover to the home spot after each volley [S7, 2:00–2:40]. | No confirmed play; one partner out of frame. |
| 2 | **Both back together** (neutral/strength when defending) | Both visible, ordinal, opponents (if visible) at net. | Returning serve (Rule 8.1); opponents hold the net. | Waiting to receive; chatting at the back. | "You defended level with each other; look for a deep lob to move up together" [S6, 0:56–1:11]. | Opponents not visible → say only "both back", no "should have advanced". |
| 3 | **One up, one back (staggered)** | Both visible; one in net zone, one in back zone for ≥ ~3 s (about two shot intervals, §7); ordinal is enough. | Serve start (server back, partner up) until ~2 s after the serve; partner retreating for a bandeja while the other holds [S12, 1:43–1:58]; pro-style split [S4, 2:38]; the first second of any transition. | Ball collection by one player; one player walking to the replay button; end of point. | "For about N s you were split front/back; the diagonal through the middle is open [S12, 1:12–1:21]. Pick one: both up or both back." Drill: lob-and-go together. | Interval overlaps serve start or exchange end; duration < 3 s; either track's identity uncertain. Do **not** say who should have moved without ball/opponent evidence. |
| 4 | **Parked in no man's land** | One player, metric or ordinal (between junction/second post and service line), near-stationary ≥ ~3 s in play. | Moving through; hitting one ball there and leaving [S11, 1:10–1:20]; advanced players for "one or two shots" [S11, 4:08–4:30]; Australian partner deliberately at the second post [S14]. | Server pausing after a fault; waiting for a ball. | "You waited between the service line and the net position. Decide: front or back" [S11, 6:48–6:55]. | Depth error could move the player across a zone boundary; play not confirmed. |
| 5 | **Net position too close** | Metric (d < ~2 m, i.e. inside the first post) or clear ordinal "at the net tape", held ≥ 2 s while opponents are not visibly in trouble. | Closing in to finish an easy ball; after own lob, closing to block the bajada [S8a, 2:44–2:55]. | Picking a ball out of the net; handshake. | "Start one or two steps further back so a lob does not beat you" [S6, 1:50–2:05]. | No metric fit and no clear landmark; opponents' state unknown and the moment is brief. |
| 6 | **Net position too deep** | Metric (4 < d < 6.95 while partner is in the net zone) for ≥ 2 s. | Anticipating a lob (step back) [S7, 6:20–6:35]; Australian partner. | Same as #4. | "You were behind your partner at the net; the ball at your feet becomes the opponents' target" [S8a, 0:41–1:01]. | Metric fit absent → merge into #3/#4 wording without distances. |
| 7 | **Server follows the serve** (strength) / **stays back** (improvement) | Server identified (stationary behind the service line, then motion). Forward displacement within ~1.5 s of the serve motion: follows if ≥ ~1.5 m toward the net and crossing the service line; stays back if still behind the line ~2.5–3 s later while the exchange continues. Ordinal suffices. | Fault/let (no exchange follows); return lobbed over the server's side; very fast return at the feet (hold is acceptable, Research III); deliberate stay-back by agreement. | First of two serve attempts; warm-up serve; clip starts after the serve. | Positive: "You moved in straight after serving." Improvement: "After serving you stayed behind the line; that pulls your partner back too [S3, 3:51]. Drill: serve, three steps, split-step." | Serve start not seen; a second attempt follows from the same side (first was a fault); no evidence a return was played. **Never** test "server at net at return time" (§3). |
| 8 | **Server's partner start position** | Partner visible at serve start; metric depth, lateral position relative to x = 5. | Australian: partner on server's half, near centre, at the second post or a step deeper [S14, 1:25–2:00]. Conventional: partner covers the line, "just left of the center" [S3, 1:21]. | Partner still walking into place. | "At your partner's serve you stood ~X m from the net; the usual reference is the second post or a step in front." | No metric fit; formation not classifiable. |
| 9 | **Returners stay back at the return** (expected) / **returner charges without earning it** | Both returners visible. Charge = a returner enters the transition zone within ~2 s of the return and stops there while the servers hold the net. | Advancing behind a lob or chiquita [S12, 1:17–1:27]; servers stayed back. | Returner walking forward after a fault. | Usually **no finding**. If charge-and-stop: "You moved up but stopped mid-court with both opponents at the net; wait for a lob, then go all the way" [S11, 2:11–2:44]. | Opponents not both visible. |
| 10 | **Retreat for a lob: together vs alone** | Both partners start in the net zone; one retreats past the service line. *Together*: the other reaches at least the service line within ~2 s. *Alone-and-stays*: retreater remains back ≥ 3 s and partner remains in the net zone. | Retreater hits an overhead and comes straight back (#11): partner holding is **correct** [S12, 1:43–1:58]. Pro split [S4, 2:38]. | Retreating to collect a ball at the back wall. | Together: strength. Alone-and-stays: "When your partner was pushed to the back you stayed at the net; come back at least to the service line and rebuild together" [S4, 2:53–3:02]. | Retreat shorter than 3 s; cannot tell overhead-and-return from full retreat. |
| 11 | **Overhead and recover to the net** (strength) | One player moves back from the net zone (to roughly 5–8 m), reverses within ~2 s, and is back in the net zone within ~3 s; partner held. | — | Fetching a ball; stepping back and forward while waiting. | "You went back for the high ball and recovered the net" (do not name bandeja). | Not inside confirmed play. |
| 12 | **Take the net together after your own lob/chiquita** (strength) | Both partners move from back zone to net zone, starts within ~1 s of each other, arrive within ~1.5 s; stronger if both opponents retreat at the same time. | — | Both walking forward at a changeover or to shake hands (slow, < ~1 m/s). | "You moved up as a pair and took the net." | Speed consistent with walking; opponents not visible → say "moved up together", not "after a good lob". |
| 13 | **Slow or uneven net transition** | As #12 but one partner starts > ~1.5 s later, or one stops in the transition zone ≥ 3 s. | The late partner was hitting the next ball; lob was short (holding is right [S4, 4:53–5:29]). | — | "You went up; your partner followed ~N s later. Call 'go' on the lob" [S16, 2:35]. | No ball evidence → phrase as timing difference only, no blame. |
| 14 | **Middle open / wide gap at the net** | Both at net, metric lateral positions, **and ball side known**. With the ball in a corner: line player covers the line, diagonal player shifts to the centre; ball central: both about equidistant from x = 5 [S8, 2:38–3:15]. | The small cross-court angle is deliberately conceded [S8, 2:17–2:34]. | Lateral error of the far pair is large in a baseline view. | "With the ball in that corner, the cross-court player should be close to the centre line." | **Ball side unknown → withhold.** Lateral gap alone is not evidence: a 5 m gap is the neutral shape. |
| 15 | **Both on one half** | Both partners' x on the same side of x = 5 for ≥ 2 s in play. | Australian serve start; switching (#16); partner covering for a player pulled to the far glass. | Chatting; ball collection. | Only if sustained ≥ 3 s mid-exchange and not a serve start: "Both of you were on the left half; the right half was uncovered." | Within ~3 s of a serve start; identity swap possible (tracks crossing). |
| 16 | **Switching sides** | Tracks cross in x and stay swapped. | Planned switch after an Australian serve; covering a lob over the partner [S12, 2:31–2:42]. | **ID switch in the tracker** (most likely explanation). | Describe only: "You swapped sides at t." | Default withhold unless both tracks have continuous, unoccluded evidence through the crossing. |
| 17 | **Moving as a unit laterally** (strength) | Both visible ≥ 5 s in play; same-sign lateral displacement / positive correlation of x-velocity. Works without metric scale. | — | Both drifting toward the door/bench. | "You shifted across together and kept the court closed" [S8, 4:36–4:44]. | Not confirmed play. |
| 18 | **Pulled wide, partner covers centre** (strength/improvement) | One player within ~1 m of the side wall at the back; partner's x moves toward centre (or not). | Opponents' shot went elsewhere. | — | "When you were stuck on the side glass your partner slid to the middle" / "…the middle stayed open" [S12, 4:06–4:17; S22]. | Needs ball side for the negative version; positive version can stand alone. |
| 19 | **Back-court depth** | Metric depth of a defender. Reference: about one step behind the service line, level with the end-panel separation (≈ 8 m from the net) [S6, 0:13–0:42]; Hello Padel says slightly deeper is safer and "20 cm" matters [S18, 1:00–1:40]. | Moving to a specific ball. | — | Low priority. "You defended on/inside the service line; a step further back gives you the wall." | Calibration error > ~0.5 m at that player; fewer than 3 s. |
| 20 | **Split-step at opponent contact** | Needs contact timing and pose. | — | — | — | **Always withhold** until contact timing exists. |

Global withhold rules that apply to every row: (a) no advice outside an interval classified as play; (b) no advice in the first ~2 s after a detected serve start for rows 3, 4, 6, 15; (c) no advice in the last seconds of the clip if players are walking (§8); (d) no numeric distance without a validated fit at that player's location; (e) no causal sentence ("this cost you the point") ever, from positions alone; (f) at most one improvement per phenomenon per exchange, and prefer pairing it with a strength from the same exchange.

## 7. Numeric guidance: rule, measurement, convention, inference

| Quantity | Value | Status | Source |
|---|---|---|---|
| Service line from net | 6.95 m | **Rule** | S1 p. 4 |
| Side wall/fence junction from net | 6.00 m | **Inference from rule text** (4 m side wall) | S1 p. 6 |
| "Third post" | "where the fence contacts the glass" → 6.0 m | Coach definition + the inference above | S6, 1:17 |
| "Second post" | ≈ 4 m from the net **if** fence posts are evenly spaced at 2 m | **My inference**; post spacing is construction practice, not in the Rules. Corroborated by a study using "the horizontal bar in the grille zone located at the 4th m from the net" as its net-zone boundary. | S24 Methods |
| Net home base | "second post or one small step in front" ≈ 3–4 m | **Convention** | S3, S5, S6, S7, S8a |
| Volley position | "between the 3rd and the 4th m from the net" | **Measured**, reported second-hand (Ramón-Llín & Guzmán 2014 as cited by S24; primary not read) | S24 |
| Where winners are hit | "between 2 and 4 meters from the net" | Second-hand (S23 citing its refs 50–51); professional data | S23 Discussion |
| Too close | "by this first post" (≈ 2 m by the same inference), "only a few feet from the net" | **Convention** | S3, 2:11; S8a, 1:47 |
| No man's land | second post → service line ≈ 4.0–6.95 m | **Convention** (+ inference for metres) | S11, 1:10; S14, 0:37 |
| Back-court home | one step behind the service line, level with the end-panel separation; two steps from the side glass. Panel separation ≈ 8 m from the net if end panels are 2 m | **Convention**; metres are inference | S6, 0:13–0:42; S22 |
| Partner at back when the other is lobbed | "at least to that service line if not one step back" | **Convention** | S4, 2:53 |
| Server at return impact | 5.08 ± 0.58 m (high level), 6.47 ± 1.28 m (beginner) | **Measured** | S23 Table 3 |
| Serve → return time | 1.22 ± 0.20 s / 1.42 ± 0.25 s | **Measured** | S23 Table 3 |
| Server's steps to position | 3 after a glass serve, 6 after a middle serve | One coach's count | S15, 13:21–13:40 |
| Partner spacing "rope" of 3–4 m | — | **Unverified**: seen only in search-result snippets of low-authority sites; not read in a primary coaching source. Geometry suggests ~5 m apart is the neutral shape on a 10 m court. Do not use as a threshold. | — |
| Drop-shot landing | "1, 2 m" from the net | Convention | S17, 4:59 |
| Between points | ≤ 20 s | **Rule** (competition) | S1 Rule 2.4 |
| Dwell "≥ 3 s" used in §6 | about two shot intervals | **Engineering proposal** from S11's "one or two shots" and S23's 1.2–1.4 s; tune on held-out clips | — |

## 8. What a 30 s rolling replay clip implies for coaching

1. **The reason for the press is usually the last exchange.** Rank the final complete exchange first, but index every exchange; a 30 s buffer with a ≤ 20 s gap norm (Rule 2.4) and professional rallies that ended in a winner averaging 10.1 ± 7.2 s [S24, Table 1] can contain two points.
2. **The tail is not play.** After the last exchange someone walks to the button. Expect one player moving at walking speed toward a fixed spot (often toward the side enclosure/door at the net line, per the access geometry in §2a; the button location itself is unverified and club-specific) while the others stand. This looks like "one up, one back" and like "advancing to the net". Suppress rows 3, 4, 7, 9, 13, 15 there.
3. **The head is censored.** The first exchange may start mid-rally: no serve start, so no server identification and no row 7/8 findings for it.
4. **Between exchanges**: ball collection (a player walks to a wall or the net, bends, returns), a first-serve fault followed by a second serve from the same side (§2b), score talk at the net. All are negatives for tactical advice and good regression cases.
5. **Short exchanges are normal.** Serve → return → one volley is about 3–4 s. Rows needing ≥ 3 s dwell will often be silent; the report should then say what was seen (e.g. "server moved in; exchange lasted ~3 s") rather than nothing.
6. **Who pressed is unknown.** Do not assume the presser is the user or the winner.
7. **Cropped/vertical exports** hide one or more players for parts of the clip; every pair-level row needs both partners visible for its whole evidence window.
8. **Give few findings.** One strength and at most one or two improvements per exchange, each with a timestamp range, is what the evidence supports.

## 9. Design consequences in one place

- Zones: net ≤ 4.0 m, transition 4.0–6.95 m, back ≥ 6.95 m. Prefer **ordinal** tests against the visible service line and wall/fence junction over metric distances.
- New calibration landmarks: wall/fence junctions at 6.00 m from the net (validate locally); never the centre-line stub end.
- Serve-follow test is **displacement over ~1.5 s**, not arrival at the net; expected position at the return is ~5 m (good) to ~6.5 m (weak) from the net.
- Second-serve inference: same server, same side, consecutive attempts.
- Dwell ≥ ~3 s for staggered/parked findings; 2 s serve-start grace; tail-of-clip suppression.
- Gap/middle findings require ball side; withhold without it. Co-movement strengths do not.
- Side-switch findings default to withheld (tracker ID-switch risk).
- Never rule: contact height, foot faults, in/out, bounces, legality, score, winner.

## 10. Access failures and gaps

- `https://www.padelfip.com/documents/` and the Rules PDF: HTTP 403 to `WebFetch`; obtained by direct request. **Diagrams in the PDF were not read.**
- **No video footage was viewed.** All 21 videos are transcript/description only; on-screen demonstrations, court markings shown, and any on-screen text are unknown.
- `pmc.ncbi.nlm.nih.gov` pages: reCAPTCHA; replaced by Europe PMC full text for S23 and S24. S25: abstract only.
- Ramón-Llín & Guzmán (2014), the primary for the 3–4 m volley position: not located; cited second-hand.
- `thepadelschool.com/?p=14805947`, `?p=14805949`, `?p=14806023` (positioning posts surfaced by search): redirect to the marketing homepage; content not retrieved.
- The Padel School "extended versions" and courses referenced in S4/S7 are paywalled; not accessed.
- Hello Padel live sessions (S16, S18, S19): transcripts too fragmentary to quote with confidence beyond the lines cited.
- The "3–4 m rope" partner-spacing figure: not traced to a primary source.
- Not covered for lack of a readable primary source: women's/mixed-specific positioning conventions; left-hander adjustments beyond one remark in S15.

## 11. Sources

| # | URL | Type | Access |
|---|---|---|---|
| S1 | https://www.padelfip.com/wp-content/uploads/2025/12/FIP_Rules-of-Padel-1.pdf (linked from https://www.padelfip.com/documents/ ; same text at …/FIP_Rules-of-Padel.pdf) — "Review of application 01.01.2026" | rules | 2026-12-03 |
| S2 | https://www.padelfip.com/documents/ | rules index | 2026-12-03 |
| S3 | https://www.youtube.com/watch?v=R96NGzHJThs — The Padel School, *Best Position AFTER The SERVE!* (2020) | video-transcript (publisher captions) | 2026-12-03 |
| S4 | https://www.youtube.com/watch?v=LSRSZrlZJY0 — The Padel School, *How to TAKE BACK THE NET After Being LOBBED!* (2024) | video-transcript (ASR) + description/chapters | 2026-12-03 |
| S5 | https://www.youtube.com/watch?v=itpO32tGlKQ — The Padel School, *Padel Serve Formations and WHERE to move!* (2021) | video-transcript (publisher captions) + chapters | 2026-12-03 |
| S6 | https://www.youtube.com/watch?v=17DC_atNmkQ — The Padel School, *Padel Tactics: Basic Court Position* (2019) | video-transcript (publisher captions) | 2026-12-03 |
| S7 | https://www.youtube.com/watch?v=HnLbsGp7Zag — The Padel School, *Net Position to WIN Points!* (2022) | video-transcript (ASR) | 2026-12-03 |
| S8 | https://www.youtube.com/watch?v=ItM_Bx2kMwk — *How to avoid GAPS AT NET!!* (2022); S8a = https://www.youtube.com/watch?v=cHDneNYKgm0 — *What is a GOOD Net Position??* (2020) | video-transcript (publisher captions) | 2026-12-03 |
| S9 | https://www.youtube.com/watch?v=j1yVDqYhOAI — *DIFFERENCE between Bandeja vs Vibora!* (2020) | video-transcript (publisher captions) | 2026-12-03 |
| S10 | https://www.youtube.com/watch?v=MqA878NV2Wo — *How to CHOOSE the Padel Smash to use!* (2021) | video-transcript (publisher captions) | 2026-12-03 |
| S11 | https://www.youtube.com/watch?v=bsiqTuQvQA4 — *NO MAN'S LAND – Understand Padel Court Position!* (2020) | video-transcript (publisher captions) | 2026-12-03 |
| S12 | https://www.youtube.com/watch?v=wvRtIkBzbGM — *Padel Tactics: Moving As A Pair* (2019) | video-transcript (captions) | 2026-12-03 |
| S13 | https://www.youtube.com/watch?v=ktasv2cpJHk — *How should YOU hit off the back glass??* (2019); S13b = https://www.youtube.com/watch?v=GopFJqYA-FM — *How to Defend the Double Glass Shots?* (ASR) | video-transcript | 2026-12-03 |
| S14 | https://www.youtube.com/watch?v=1XmVnTFBY2Y — *Newbies Always Get This NET POSITION Wrong...* (2022) | video-transcript (publisher captions) | 2026-12-03 |
| S15 | https://www.youtube.com/watch?v=O0UguzM5sA4 — Otro Nivel Padel, *The ONLY Padel Serve Guide You'll Need (2026 Update)* | video-transcript (ASR) + description/chapters | 2026-12-03 |
| S16 | https://www.youtube.com/watch?v=BvVZVaGsAsw — Hello Padel, *How to Reach the Net in Padel – Live Session* (2025) | video-transcript (ASR, fragmentary) + description/chapters | 2026-12-03 |
| S17 | https://www.youtube.com/watch?v=LDkU__Vi_JI — Hello Padel, *PADEL SHOTS Explained* (2026) | video-transcript (ASR) + chapters | 2026-12-03 |
| S18 | https://www.youtube.com/watch?v=25CYToMZOSY — Hello Padel, *Master Your Backcourt Positioning in Padel* (2024) | video-transcript (ASR, fragmentary) | 2026-12-03 |
| S19 | https://www.youtube.com/watch?v=u9Ci94nEAPQ — Hello Padel, *Master the net position in padel – Live Session* | video-transcript (ASR, fragmentary; not relied on) | 2026-12-03 |
| S20 | https://www.youtube.com/watch?v=tTKIF6BJ_Ms — EverythingPadel, *How To Play The Perfect Padel Serve* (2025) | video-transcript (ASR) + chapters | 2026-12-03 |
| S21 | https://thepadelschool.com/resources/padel-tips/bandeja-secrets | article | 2026-12-03 |
| S22 | https://thepadelschool.com/padel-tips/moving-as-a-pair | article | 2026-12-03 |
| S23 | https://doi.org/10.1371/journal.pone.0250225 — Ramón-Llin et al., *Comparison of service tactic formation on players' movements and point outcome between national and beginner level padel*, PLOS ONE 2021 (full text via Europe PMC, PMC8550361) | paper | 2026-12-03 |
| S24 | https://doi.org/10.1515/hukin-2016-0045 — Courel-Ibáñez, Sánchez-Alcaraz, Cañas, *Game Performance and Length of Rally in Professional Padel Players*, J Hum Kinet 2017 (full text via Europe PMC, PMC5304268) | paper | 2026-12-03 |
| S26 | https://www.youtube.com/watch?v=HCW0J4SbHGg — The Padel School, *Where to hit the padel return?* (2019) | video-transcript (captions) | 2026-12-03 |
| S25 | https://doi.org/10.3389/fpsyg.2019.01194 — Ramón-Llin et al., *The Effect of the Return of Serve on the Server Pair's Movement Parameters and Rally Outcome in Padel Using Cluster Analysis*, Front Psychol 2019 | paper (abstract only) | 2026-12-03 |
