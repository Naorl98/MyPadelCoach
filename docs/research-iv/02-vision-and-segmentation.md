# Research IV / 02 — Vision and segmentation for 30-second padel court replays

Date: 3 December 2026. Scope: court calibration, player tracking and target-court membership, ball
detection, hit detection, rally segmentation and audio, for a CPU-only media service (about 1 GB free
RAM, no GPU) that processes ~30 s clips (910x512 at 30 fps from a fixed camera behind the baseline, or
a 512x682 sliding-crop export) in which neighbouring courts are visible through glass.

How this was done: primary papers were downloaded and their method and evaluation sections read as
text (`pdftotext`, Europe PMC full-text XML). Repository licences were read from the licence files or
the GitHub API. Nothing was run: no model was downloaded, benchmarked or tried on our clips. Every
CPU speed in this document is an estimate unless it is quoted from `docs/results.md`. Section 9 lists
what could not be accessed.

## 0. What the earlier documents already established, and what this adds

Already established (not repeated here beyond one line each):

| Topic | Established in | State |
| --- | --- | --- |
| Audio-only proposals merge pauses into one 0–30 s interval; raising the onset threshold does not fix it | Experimental Deep Dive; `results.md` | measured on 3 recording windows |
| No single cue (player speed, impacts, both-sides-moving) transfers between the two annotated clips | `results.md` (`lab/rally_cues.py`) | measured, 10.5 s of labelled play in total |
| Decorte et al. report 92 % hit F1 at a 250 ms collar; this is hit spotting, not replay segmentation | Research I | headline numbers only |
| TrackNet, WASB, TrackNetV3 headline F1; WASB outputs one ball per frame; PadelTracker100 is two WPT matches | Research III appendix B | headline numbers only |
| ByteTrack keeps low-score detections, which are also what neighbours and reflections produce | Research I | design note |
| Sliding crop is recoverable as a similarity transform over a fixed view | Research III | measured (0.36 px median hold-out) |
| Pinhole + k1 court fit with far-service-line and net-top hold-out works without the near baseline | `architecture.md`, `results.md` | measured on 2 real clips + rendered courts |
| Courel-Ibáñez: more than half of points scored between 5 and 11 s | Research III | one number |

What this document adds:

1. The methods and evaluation detail of Decorte et al.: features, network size, split, error rates,
   how spectators are removed, how the hitter is assigned, and why each number does or does not
   transfer (section 4.1).
2. A correction: Zenodo record 17020011 is **PadelTracker100 v2 (labels only, 69.8 MB)**, not the
   Decorte dataset. The Decorte data sits on an imec Nextcloud share with no stated licence.
3. Numeric timing priors for the segmenter: shots per second, rally length and rest between points,
   by playing level, with sources (section 4.3).
4. Licences actually read from the repositories. Two are blocking: `padel_analytics` is CC BY-NC-SA
   4.0, and `TennisCourtDetector` and the PyTorch `TrackNet` port have no licence at all (section 3,
   section 6).
5. SportsMOT and GTA-Link numbers that say where tracking errors come from (association, not
   detection) and what an offline tracklet merger buys (section 2.1).
6. The finding that no paper evaluates target-court membership through glass separately from
   tracking; the three published filters and what they assume (section 2.2).
7. Acoustic evidence on racket, glass and neighbouring-court sound, and the fact that our 16 kHz
   audio extraction discards the band the published detectors use (section 5).
8. A concrete build order with default parameters and the measured results that would justify a
   heavier model (section 7).

## 1. Court calibration

### 1.1 Evidence

| Source | Data and camera | What was measured | Limits | Consequence for us |
| --- | --- | --- | --- | --- |
| TennisCourtDetector (yastrebksv, repo README) [S10] | 8,841 frames from YouTube tennis highlights, 1280x720 broadcast main camera, hard/clay/grass; labels made by a classical detector then filtered by hand; 75/25 split | Heatmap CNN (TrackNet-like, single frame, 640x360, 14 keypoints + centre). Keypoint correct if within 7 px: accuracy 0.933 base, 0.961 with line refinement + homography; median error 2.83 px base, 1.83 px with both | Tennis only; broadcast view with the whole court in frame; split is by frame, not by venue; **no licence file** (GitHub API: `license: null`), weights on Google Drive | Not usable: wrong sport, wrong view, no licence. Its useful idea is the post-processing order: predict points, snap to detected white-line intersections, then enforce one homography |
| Wennerblom & Arronet 2023, bachelor thesis, padel [S11] | Recordings from a padel streaming company (Padelplay), camera above the court, 3 courts, some court elements cut off by the zoom | Background frame, Canny, Hough, keep horizontal lines, merge, pick points, homography. Best detections 1.16–1.46 px mean error (0.54–0.92 %) per court | Authors: accuracy is consistent "whenever a detection was made", but the frequency of successful detections "exhibited some inconsistency"; no failure rate table found in the text | Line-only Hough pipelines are accurate when they work and silent about how often they work. Our fit must report a per-venue success rate, not only error on successes |
| Decorte et al. 2024 [S1] | 11 tournaments, fixed sloped broadcast camera | Colour-based contour and corner approximation was tried and shown inaccurate (their Fig. 3); they use **one manual homography per tournament** | No automatic calibration is evaluated | The only peer-reviewed padel pipeline with a fixed camera gave up on automatic calibration. Manual marking must stay as a fallback |
| Javadiha et al. 2021, Sensors [S12] | 24 WPT matches, 1080p, camera 7.6 m high and 15.5 m behind the glass; plus one amateur video (camera about 4.6 m high) | 4-corner homography. The amateur video had uncorrected lens distortion and **no visible court corners**, so it was only assessed qualitatively | No quantitative amateur result | Confirms our failure case is the normal case for club cameras. A distortion term and a fit that does not need corners are required, which `modelfit.py` already has |
| PnLCalib (Gutiérrez-Pérez & Agudo) [S13] | Soccer broadcast | Points-and-lines optimisation for field registration | Only the abstract and introduction were read; soccer | Supports using line evidence jointly with points instead of keypoints alone. No number is taken from it |
| Roboflow Universe padel keypoint sets (`padel_court_keypoints`, `padel-field-detection`) [S30] | Unknown | Not readable (HTTP 403 to the fetcher); search snippets show 10 classes `p1..p10` and CC BY 4.0 on one of them | Unverified provenance, no description published | Candidate pre-training data only after a manual look at the images and licence |

### 1.2 Geometric fit, learned keypoints, temporal calibration

* **Geometric line fitting** (what we have): needs no training data and fails loudly when a hold-out
  landmark disagrees. Its published weakness is success rate, not accuracy [S11].
* **Learned keypoints**: the only padel-specific sets are unreviewed community uploads; the one
  well-documented court-keypoint model is tennis, broadcast, unlicensed [S10]. A keypoint model trained
  on full-court views predicts points for corners that are not in the frame; that is exactly the
  off-screen near baseline. No source read here evaluates keypoints on partial padel views.
* **Temporal calibration**: the sports-field literature uses it for moving broadcast cameras. Our
  camera is fixed, so temporal aggregation reduces to the median background over the static segment
  (already implemented) and, for sliding crops, the stitched canvas (already implemented).

### 1.3 What holds when the near baseline is off-screen

A floor homography needs four points, no three collinear, spread in depth. With the near baseline and
both near corners missing, the candidates that remain on the floor are: the two ends of the near
service line at the side walls, the two ends of the far service line, the two service T points, the
net-post feet, and the far corners. The two service lines alone span 13.9 m of the 20 m depth, which is
a well-conditioned base. The net top (0.88 m centre, 0.92 m at the posts) is off the floor and fixes
camera height, which a homography alone cannot. This is the set `modelfit.py` uses. The literature
adds nothing better for this view; it adds two test obligations:

1. Report **success rate per venue** (fit valid / clips tried), split by wide, corner and cropped
   views. `results.md` has two real venues and no real corner camera.
2. Report error **where feet are measured**, near and far separately. Javadiha et al. found far-side
   depth error amplified 2.0–4.6 times relative to the pixel error at the feet [S12].

Decision: keep the geometric fit. Consider a learned keypoint model only if the fit fails on more
than about 1 venue in 5 across at least 10 venues, and then it needs our own labelled frames because
no licensed padel model exists.

## 2. Player tracking and target-court membership

### 2.1 Trackers and fragment association

| Source | Data | Measured | Consequence |
| --- | --- | --- | --- |
| SportsMOT, ICCV 2023 [S14] | 240 clips, 720p, 25 fps, basketball/volleyball/football broadcast; only players on the court are annotated (spectators, referees, coaches excluded) | Test set, trained on train split: ByteTrack HOTA 62.8, AssA 51.2, DetA 77.1; OC-SORT HOTA 71.9, AssA 59.8, DetA 86.4. Authors' conclusion: the key difficulty is association, because motion is fast and variable and appearance is similar | Detection is not the bottleneck in sports; association is. Because non-players are simply not annotated, a detector fine-tuned on SportsMOT learns "player on the field" implicitly; membership is never scored on its own |
| ByteTrack [S15], OC-SORT [S16], BoT-SORT [S17], Deep OC-SORT [S18] | MOT17/MOT20/DanceTrack pedestrians and dancers | Papers were downloaded; only the SportsMOT comparison above was re-read for numbers. Design differences: ByteTrack re-uses low-score boxes; OC-SORT corrects Kalman drift after occlusion with observation-based re-update and a velocity-direction cost; BoT-SORT adds camera-motion compensation and ReID; Deep OC-SORT adds adaptive appearance weighting | With four players per court and a fixed camera, camera-motion compensation is irrelevant (the stabiliser already removes crop motion). OC-SORT-style occlusion recovery is the relevant idea. ByteTrack's low-score pass should run **after** the membership gate, never before it |
| GTA-Link (Sun et al. 2024) [S19] | SportsMOT and SoccerNet test sets; YOLOX detector; OSNet ReID features | Offline plug-in: split tracklets that mix identities (DBSCAN on appearance), then merge fragments (hierarchical clustering). SportsMOT: SORT HOTA 56.28 to 66.52; ByteTrack 63.46 to 69.74; Deep-EIoU 77.21 to 81.04. ID switches for ByteTrack 3147 to 2107 | A cheap online tracker plus an offline merge recovers most of the gap to a heavier tracker. That is the right shape for a 30 s offline clip. Its ReID network is an extra model on CPU; with four players, side-of-net, position continuity and the "at most two per side" constraint can replace appearance for most merges |
| Decorte et al. 2024 [S1] | 99 pro rallies | Re-identification without appearance: when a track ends and a new one starts while the other three persist, the new track inherits the lost identity; assumes four players and that both players of a side are rarely lost together | A published padel precedent for constraint-based merging. It fails in our footage exactly when a near player is below the frame and a neighbour appears, so it must run on membership-filtered tracks only |

Licences (GitHub API, read 3 Dec 2026): ByteTrack, OC-SORT, BoT-SORT, Deep OC-SORT and GTA-Link are
MIT. YOLOX is Apache-2.0. BoxMOT (the common wrapper for these trackers) reported `NOASSERTION` and is
distributed as AGPL-3.0 according to its repository; do not ship it without checking. Ultralytics
YOLO, used by most hobby padel repositories, is AGPL-3.0.

### 2.2 Target-court membership

**Finding: no paper read here evaluates "this person belongs to the filmed court" as its own task.**
It appears as an unreported preprocessing step in three forms:

| Source | Filter | Evaluated? | What it assumes |
| --- | --- | --- | --- |
| Decorte et al. [S1] | Court trapezoid from the homography corners plus a padding region; a pose's bounding box must overlap it | No. Only the downstream hit-assignment accuracy is given | Broadcast main court with spectators behind the glass, no second court in view |
| Chaudhury & Kimura 2020 [S20] | Table tennis from arbitrary camera angles (72 videos of about 1 h). A heuristic score picks the two players; person-ReID features aggregated over time form two clusters, and detections far from both are rejected | Indirectly: rally-detection F1 rises from 0.79 with global frame features to 0.89 with features from the retained players only | Two players, long video, spectators look different from players |
| SportsMOT [S14] | Only on-court players are labelled, so the detector learns the filter | No separate score | Training data from the same broadcast domain |
| Javadiha et al. [S12] | None described; notes glass reflects players and public | No | — |

The Chaudhury result is the one piece of published evidence that isolating the target players
improves rally detection in unstructured footage (+0.10 F1). It supports ordering membership before
segmentation.

Design consequences from measured errors:

* **Ground point.** Javadiha et al. [S12] compared foot estimates on 1080p pro footage: pose-based
  (hip x, mean ankle y) gave mean depth error about 14 cm; bounding-box bottom-centre gave about
  58–59 cm, with under 1.2 % of samples within 50 cm in depth versus 95–97.5 % for pose. Our detector
  is box-only at 910x512, so the margin for the in-court test has to absorb roughly 0.6 m of box error
  plus the 0.35–0.4 m calibration hold-out error measured in `results.md`, and more at the far end
  where one pixel is about a third of a metre.
* **Margins must be anisotropic.** Laterally the court is bounded by walls at x = 0 and x = 10; a
  player cannot stand outside them except through a door. Depth is where box error concentrates. A
  default worth testing: lateral margin 0.5 m; depth margin 0.75 m on the near half and 1.5 m beyond
  the far service line. These are starting values, not measured optima.
* **Truncated feet.** For a near player whose box touches the bottom of the frame, the box bottom is
  not a foot. With a full camera model (we have one), project the top of the box as a head at
  1.70 m ± 0.15 m to get a ground point with an explicit uncertainty band; fall back to "unknown",
  never to "inside".
* **Temporal voting.** Decide per track, not per box: fraction of samples inside, with hysteresis
  (enter at 0.7 or more inside over 1 s or more; leave only after 2 s outside), three states (target,
  external, unknown). A track that is ever target stays target while visible, which preserves a player
  who steps out through the door.
* **Never promote by count.** Decorte's four-player assumption is safe only after the filter.

How to evaluate it separately (no benchmark exists, so define ours): per-track precision and recall
of the target label against hand labels; foreign tracks reaching the picker per clip; share of
motion or hit-validation evidence contributed by non-target tracks; target players dropped per clip.
Slice by: neighbour court left / right / behind, cropped export, near player truncated.

## 3. Ball

### 3.1 Candidates

| Method | Input | Reported result and dataset | Speed as published | Code licence / weights | Padel evidence |
| --- | --- | --- | --- | --- | --- |
| Motion + colour candidates (classical) | Native frames, 3-frame difference, yellow-green gate, 2–8 px blobs, top-k per frame | TrackNet paper's classical baseline (Archana): P 92.5 / R 74.5 / F1 82.5 on one broadcast tennis match [S2]. Ours: ball found in 1.7 % of frames in an earlier lab run (`results.md`) | CPU real-time | Ours | Ours only, and poor so far |
| TrackNet (Huang et al. 2019) [S2] | 3 frames at 640x360 (resized from 1280x720, 30 fps), VGG16 encoder + deconvolution, heatmap | Tennis: P 99.7 / R 97.3 / F1 98.5 on the original single-match dataset; **10-fold on the wider set: P 95.3 / R 75.7 / F1 84.3**; tennis weights on badminton: F1 35.2 (from Research III). Tolerance 5 px; ball diameter 2–12 px, mean about 5 px | Not a CPU figure | Original code on NYCU GitLab: licence not checked. PyTorch port `yastrebksv/TrackNet`: **no licence**, weights on Google Drive | Decorte used tennis-pretrained TrackNet for padel hit assignment and reports no ball metric [S1] |
| TrackNetV2 (Sun et al. 2020) | 3-in 3-out at 512x288 | WASB re-implementation: tennis F1 89.4, badminton 90.5 at 4 px [S3]. Calvanese thesis, padel: see right | 55 FPS (tennis) on V100 GPUs in WASB's setup [S3] | Official: not checked. Re-implementations: `Chang-Chia-Chi` (TF2) MIT, `mareksubocz` (PyTorch, archived) MIT | **Calvanese 2023 thesis [S6]**: TrackNetV2 trained on 7,100 labelled frames from 5 WPT broadcasts (25 fps, 640x360 input), validated on 2,847 frames (2,690 from a sixth WPT broadcast, 157 from a training video). Best 3-frame variant: mean error about 1.4 px on detected frames, about 97 % within 5 px. Table text was partly garbled in extraction; treat as approximate |
| TrackNetV3 (Chen & Wang 2023) [S4] | 8-frame sequences + estimated median background; InpaintNet (16-frame) fills gaps | Badminton shuttlecock test split: Acc 97.51, P 97.79, R 99.33, F1 98.56 (V2 in the same table: F1 97.03) | 25.1 FPS, hardware not stated | README: MIT for code **and checkpoints**, commercial use allowed; GitHub API returns `NOASSERTION`, so read the LICENSE file. Checkpoints on Google Drive | None. Needs a stable background: valid only on a static segment or the stabilised canvas. Inpainted points are not observations |
| TrackNetV4 (Raj et al. 2024) [S5] | TrackNetV2 + learnable motion-attention maps from frame differences | Tennis, authors' protocol (i): F1 97.1 to 97.5 with motion fusion; speed 156.9 to 155.7 FPS on GPU | GPU | Repo MIT (API); weight availability not checked | None. The idea transfers cheaply: feed frame differences as an extra input |
| WASB (Tarashima et al., BMVC 2023) [S3] | 3 frames at 512x288, small HRNet with a full-resolution stem, 1.5 M parameters, online tracker choosing among heatmap blobs | F1 at 4 px, step 1: tennis 95.6, badminton 93.1, volleyball 88.0, soccer 88.2, basketball 82.6. Step 3: tennis 94.0. Datasets are 720p 30 fps broadcast (tennis: 7 train / 3 test games) | Tennis 35.2 FPS (step 1), 58.2 FPS (step 3) on a 4x V100 server | Code MIT. 35 weights (7 models x 5 sports) linked on Google Drive; **no licence stated for weights**; they were trained on third-party datasets whose terms are not stated | None. Authors' stated limit: at most one ball per frame; validated only on HD/FHD at 25–30 fps |
| `padel_analytics` (GitHub) [S7] | Fixed camera, 12 court keypoints clicked by the user | No metrics published | Needs 8 GB VRAM at default batch sizes | **CC BY-NC-SA 4.0** (non-commercial, share-alike). Weights on Google Drive, training data undisclosed | Padel, but unusable in a product and unmeasured |
| PadelTracker100 v2 [S8][S9] | Labels for about 100,000 frames, two 2022 WPT Finals matches, 1080p 30 fps, one camera | Dataset, not a model: ball boxes, 17-keypoint poses, homography positions, 40,135 shot-annotated frames in six classes | — | Labels CC BY 4.0 (69.8 MB: `labels.zip`, a notebook, scripts). **Video is not included**; the record links to YouTube, so the footage stays under the broadcaster's terms | The only sizeable padel ball labels. Authors' own limitation: professionals only, single angle, no variation in lighting or court type |

"Downloadable" above means a link is published. No weight file was downloaded in this pass.

### 3.2 CPU feasibility (estimate, not a measurement)

No source gives a CPU figure and none ships ONNX. All three network families are plain convolutional
models, so ONNX export should be routine, but that is untested. Order-of-magnitude reasoning for this
laptop: TrackNetV2 at 512x288 costs roughly 60 G multiply-adds per 3-frame forward pass (two 64-channel
convolutions at full resolution dominate), about 20 G per frame, which is the same order as YOLOX-s at
640x640 (26.8 GFLOPs). `results.md` measured YOLOX-s at 0.4–0.9 s per inference here. A dense pass over
900 frames is therefore roughly 300 forward passes, **2–4.5 minutes**, which by itself exceeds the
whole processing budget. WASB has fewer parameters but keeps high-resolution feature maps, so it is
unlikely to be much cheaper. Consequence: a heatmap model is affordable only on windows (for example
±0.5 s around 10–15 candidate impacts, about 300–450 frames, roughly 1–2 minutes), never on the whole
clip. Measure with a 30-frame ONNX Runtime benchmark before any other work on these models.

### 3.3 What the published accuracy does and does not establish

**Results on professional tennis, badminton and padel broadcasts do not establish accuracy on amateur
club replays.** Specific reasons, each traceable to a source:

* Same-match splits inflate results. TrackNet falls from F1 98.5 to 84.3 when evaluated by
  cross-validation over more varied footage, and to 35.2 across sports [S2]. Calvanese's
  validation footage is a different match but the same circuit and broadcast camera [S6].
* Scale. TrackNet's ball averages about 5 px in diameter [S2]. WASB validates on HD/FHD only [S3].
  Our source is 910x512 and the far half of the court is small in the image; a 6.35–6.77 cm ball is
  expected to be about 1.5–3 px there (to be measured). The 512x682 export is an up-scaled crop
  (scale 1.333, Research III) and adds no detail.
* One ball. WASB returns at most one position per frame [S3]; our clips show spare balls on the
  floor, a ball in the hand, and balls on the neighbouring court.
* Background. TrackNetV3 conditions on a median background [S4], which a sliding crop does not have
  until it is stabilised.
* Glass. None of the datasets contains a second court seen through glass, or reflections of the ball.

The test that would establish it: label the ball in at least 1,500 frames taken from at least 6 clips
across at least 3 recording windows and 2 venues, using the eight-way visibility labels from
Research III; split by recording window; report F1 at 4 px in source pixels, separately for near half,
far half, and frames with a spare ball visible; report false lock-on per minute and the share of
audio-validated hits that have a ball candidate within 0.2 s. Run the classical baseline, WASB-tennis
and TrackNetV3 on the same frames.

## 4. Hit detection and rally segmentation are separate tasks

### 4.1 Decorte, Slembrouck, Verstockt et al., CVPRW 2024 [S1] — read in full

* **Data.** 5 h 28 min of padel from Play Sports: highlight summaries plus two full matches, fixed
  sloped broadcast camera, 25 fps. Annotated subset: 99 rallies from 11 tournaments (8 indoor, 3
  outdoor), **2,377 hits** with onset and offset labelled in Label Studio (9 h 53 min of labelling);
  319 of them (two tournaments) also carry the hitting player. **Rally start and end frames were
  marked by hand** to exclude replays and moving cameras. Dataset link:
  `cloud.ilabt.imec.be/index.php/s/TFimLDWno6W9ED3` (responded HTTP 200 on 3 Dec 2026; contents and
  licence not inspected; the paper states no licence).
* **Audio model.** Adapted SED-net CRNN: three 64-channel 3x3 convolutions with frequency pooling,
  two bidirectional GRUs, time-distributed dense, sigmoid; binary focal cross-entropy; **109,159
  parameters** (reduced from 362,829). Input: 40 log-mel bands, FFT 2,048, 50 % overlap, sequences of
  256 frames. The paper writes "0–42 kHz"; its spectrogram figures span 0–24 kHz, so 48 kHz audio is
  the likely meaning. Adam, learning rate 0.001, batch 128.
* **Evaluation.** `sed_eval` event-based matching, collar 250 ms or at least 50 % overlap; four
  splits with whole rallies kept together, 70/30 each. **Mean F1 92 % (σ 1.6 %)**. The split-1 model:
  error rate 0.16, of which **deletions 0.13 and insertions 0.03**. The detector misses about four
  times more than it invents.
* **Failures.** Misses: slice shots "which produce little to no sound", also under-represented.
  False alarms: racket against the metal frame, players running into the plexiglass, hard stomps,
  racket hitting the floor just after a hit. Shouting is named as interference.
* **Other modalities.** Video is not used to detect hits. Around each audio hit a window (padded to
  500 ms, 12 frames) is searched with a **tennis-pretrained TrackNet** for the ball and YOLO pose for
  wrists; the closest wrist wins a distance-weighted majority vote; a second sweep enforces that
  teams alternate. Players are kept if their box overlaps the padded court trapezoid. Calibration is
  manual per tournament.
* **Hitter assignment.** 83.70 % per player, 86.83 % per team on 319 hits in 16 rallies (per-rally
  range 40–100 %). Confusions are mostly between the players facing each other (1 with 3, 2 with 4),
  because in the image the far player near the net overlaps the near player.
* **Derived, not stated by the authors:** 2,377 / 99 = 24 hits per rally. These are highlight
  rallies, about 2.5 times the professional mean, so the set over-represents long exchanges.

What transfers: the architecture is tiny and would run in well under a second on our CPU; the failure
list is a ready-made negative class list; "audio first, look at video only near hits" is the right
cost structure. What does not: the audio is a broadcast mix on a single show court, the rallies are
pre-cut so the model never hears a pause, a ball collection or a neighbouring court, and the 92 % says
nothing about where a rally starts or ends. Before training on their data, read the share's terms.

### 4.2 Other hit-detection and segmentation work

| Source | Data | Method and result | Consequence |
| --- | --- | --- | --- |
| TennisExpert (arXiv 2603.13397) [S21] | Hundreds of hours of tennis broadcast | Rally clips are cut by an **audio-only hit network** trained with crowd, clapping and announcer noise overlaid; hits are clustered in time into candidate rallies; clips are kept only if the standard court view and scoreboard are visible. No segmentation metric reported | Audio-hit clustering is current practice for cutting rallies, and even there a **visual validity filter** is applied afterwards. Augment with overlaid noise if we ever train |
| SmartTennisTV (Ghosh et al. 2018) [S22] | Tennis broadcast | Per-frame HOG + chi-square-kernel SVM, rally vs non-rally, smoothed over time; mean F1 97.46 % | Works because the broadcast only shows the overhead view during play. A fixed court camera has no such cue; the number does not transfer |
| Chaudhury & Kimura 2020 [S20] | 72 amateur-style table-tennis videos, arbitrary angles | Rally detector F1 0.79 with frame features, 0.89 with player-level features | Player-level features from the right people beat scene-level features |
| MonoTrack (Liu & Wang, CVPRW 2022) [S23] | Badminton singles broadcast | HitNet classifies each frame as no hit / near hit / far hit from court, pose and shuttle trajectories, then a constrained optimisation uses domain knowledge: about 1 s between hits and alternation of sides | Precedent for decoding hits with explicit priors on gap and alternation instead of trusting per-frame scores |
| E2E-Spot (Hong et al., ECCV 2022) [S24] | Tennis, figure skating, FineGym, FineDiving | End-to-end frame-accurate event spotting (hit and bounce) within 1–2 frames | The learned alternative. Needs frame-accurate labels on our footage and long clip context; a later option, not a first build |
| Huang et al. 2012 [S25] | Three complete tennis games | Audio + visual fusion for hit detection; abstract reports about 30 points absolute F improvement over audio alone on a doubles game | Abstract only. Supports fusion; no number is relied on |
| Tennis acoustic timing pilot (JFMK 2025) [S26] | GoPro at 240 fps, 48 kHz built-in microphone, club courts with wind and adjacent-court sound | Peak picking with normalised amplitude over 0.4 and **minimum spacing 390 ms**; ML classifier of racket impact vs ground rebound over 95 %; whole system on court 85 % | A consumer microphone on a club court, with neighbours, loses about 10 points between classifier accuracy and system accuracy. The bounce is "often lower in amplitude than the environmental noise" |

Hidden-Markov and hysteresis models: the classic play/break HMM literature for broadcast sport was
not re-read in this pass and no number is quoted from it. The relevant modern evidence is MonoTrack's
constrained decoding [S23] and the fact that Decorte, TennisExpert and our own pipeline all end with
a hand-written temporal rule. For 30 s clips with 10.5 s of labelled play, a model with hand-set
duration priors is the only kind that can be specified without training data.

### 4.3 Padel timing priors

| Quantity | Value | Sample | Source |
| --- | --- | --- | --- |
| Shots per second in play (point pace) | Men 0.80; women 0.73–0.75 | 35,145 hits, 3,239 points, 20 WPT matches 2020, quarter-finals onward | Martín-Miguel et al. 2024 [S27] |
| Point duration, pro | Men 13.5–14.8 s with 10–11 hits; women 14.4–16.2 s | same | [S27] |
| Rally duration, pro | Men 11.6 ± 10.6 s; women 18.7 ± 13.4 s | Padel Pro Tour | Lupo et al. 2018 [S28] |
| Rally length distribution, pro men | 26.1 % of rallies last 1–4 s (398 of 1,527); over half of points are scored between 5 and 11 s; winners' scored points 10.91 ± 7.58 s | 1,527 rallies, 10 matches, 2013 WPT Masters Finals | Courel-Ibáñez et al. 2017 [S29] |
| Share of pro points under 10 s | "almost 50 %" | WPT | Sánchez-Alcaraz et al. 2021, via review [S31] |
| Strokes per rally, pro | Men 9.3–9.9 or 9.4 ± 9.5; women 12 or 9.1 ± 5.4; about 60 % of points have 10 or fewer | WPT / PPT | [S28], [S31] |
| Rally, regional level | 9 s; about 7 strokes (SD 8) | Spanish regional competition | Sánchez-Alcaraz 2014, cited in [S28] |
| Rally, juniors | U16 boys 8.9 s, 6.1 strokes; U18 boys 12.0 s, 8.0 strokes; girls 11.3–11.7 s, 6.9–7.2 strokes | 12 national semi-finals and finals | García-Benítez et al. 2018, via [S31] |
| Rally, sub-elite adults, simulated matches | **6.50 ± 0.33 s, 4.53 ± 0.28 strokes** | 6 padel sessions, Lithuanian A-level players | Paulauskas et al. 2025 [S32] |
| Strokes per rally, recreational | 4–6 | secondary citation | cited in [S32] |
| Rest between points, pro | Men 24.7 ± 25.3 s; women 21.4 ± 18.9 s | PPT | [S28] |
| Rest between points, other levels | PPT 17.2 ± 7.7 and 20.3 ± 7.2 s; regional 14.95 ± 6.32 s; juniors 14.1–15.6 s; sub-elite simulated 17.36 ± 2.72 s | various | Mellado-Arbelo & Baiget 2022 review [S33]; [S31]; [S32] |
| Rest and score | Under 10 s at non-key moments, 10–20 s at key moments | 701 points, regional men | via [S31] |
| Rule ceiling | 20 s between points, 90 s at changes of end | FIP rules as cited by [S31] | [S31] |
| Work and recovery bouts | 5–15 s and 10–20 s | review statement | [S29] |
| Share of match time in play | 29–35 % juniors; about 30 % pro; 45.9 % in one regional sample | — | [S31] |

Derived defaults (my arithmetic, to be tuned out of sample):

* **Mean gap between racket hits** is about 1 / pace = 1.25 s (pro men) to 1.4 s (pro women); the
  sub-elite sample gives 6.50 / 4.53 = 1.43 s per stroke. Point duration includes the flight after the
  last hit, so true gaps are slightly shorter. No source gives the gap distribution. Working range for
  a racket-to-racket gap: 0.4 s (volley exchange; the tennis study assumes no two impacts under
  0.39 s [S26]) to about 4 s (lob, bounce and back-wall rebound before the next contact). The 4 s
  ceiling is a hypothesis; our code currently uses 3.5 s.
* **Audio impulses are denser than hits**: a floor bounce and often a wall contact fall between two
  racket hits, so impulse gaps inside play cluster well under 1 s.
* **Minimum rally is one hit.** An ace, a serve fault or a missed return is a complete point. A
  quarter of professional rallies end within 4 s [S29], which at 0.8 shots/s is at most three hits,
  and club rallies average 4–6 strokes. The current rule "at least 3 impulses" discards real points
  by construction.
* **A 30 s replay normally contains a pause.** With rallies of about 6–13 s and rests of about 15–20 s,
  a window that ends a few seconds after a point holds: possibly the tail of the previous point, a
  rest of 10–20 s with ball collection, a serve, and the saved point. All three of our recording
  windows have this shape (pauses of 16.9 s, 4.5 s and 9 s in the Deep Dive table).

## 5. Audio: racket vs wall or glass vs neighbouring court

What is documented:

* **Racket.** Padel rackets are solid and perforated, with a foam core that absorbs vibration;
  carbon faces give a "drier", sharper sound than fibreglass (Piana et al. 2025, descriptive) [S34].
  Slices can be nearly silent [S1].
* **Glass and mesh.** Glass struck by the ball vibrates and radiates; thicker glass is louder and
  sharper [S34]. A UK consultant summary describes wall strikes as a low-frequency bang and mesh
  strikes as higher-frequency ringing (industry source, not peer reviewed) [S35].
* **Level.** Measured sound power of one court with four male amateurs: 89.2 dB(A) without shouting,
  91.1 dB(A) with; Dutch guidance uses 91 dB(A) [S34].
* **Propagation, which is what separates courts.** In Piana et al.'s ambisonic maps, **high
  frequencies leave through the long open (mesh) sides, while low frequencies pass beyond the glass
  screens**; four of six microphones were behind glass and were excluded from the power estimate
  because of screening [S34]. Their one-third-octave spectra are figures and could not be read as
  numbers.
* **Neighbour interference is normal.** The tennis pilot recorded adjacent-court sound in every
  session and its on-court accuracy was 85 % against over 95 % for the classifier alone [S26].
* **Bandwidth.** Decorte uses 40 mel bands over the full band of 48 kHz audio [S1]. Gossard et al.
  detect table-tennis bounces after a 10 kHz high-pass, in 15 ms windows, with precision 0.98 and
  recall about 0.95–1.0, and classify the surface with a six-layer CNN that runs in 4.2 ± 1.1 ms on a
  laptop i7 [S36]. Table tennis is a harder, higher-pitched impact; the lesson is the pipeline shape
  (energy peak for timing, small classifier for type), not the 10 kHz figure.

No source gives numeric spectral features that separate padel racket hits from glass hits, or own-court
from neighbouring-court impacts. That is a gap, and these are the testable hypotheses it leaves:

1. A hit on our court reaches a camera microphone inside or above the enclosure directly. A hit on a
   neighbouring court arrives through at least one glass wall or around the mesh, so it should be
   **relatively poorer above a few kHz** and have a slower attack. Features: ratio of energy above
   4 kHz to energy in 0.5–2 kHz, spectral centroid, rise time of the envelope, level relative to the
   clip's loudest impacts.
2. Level alone cannot separate them: a far-side hit on our court is 20 m or more from the camera,
   and the near side of an adjacent court can be closer.
3. Glass: longer decay and more low-frequency energy than a racket hit. Mesh: rattle with a long tail.

**Immediate consequence: the media service extracts audio at 16 kHz mono (Deep Dive), which removes
everything above 8 kHz before any feature is computed.** Extract at the file's native rate (44.1 or
48 kHz) for impact features; first check the uploaded files' AAC bandwidth, because a replay vendor may
already low-pass the audio.

Measurement that would turn the hypotheses into numbers: hand-label about 300 onsets from at least 3
recording windows as own racket / own floor / own glass or mesh / neighbour / voice or other (label
from video, at 30 fps, with "cannot tell" allowed), then report per-feature AUC for own-vs-neighbour
and racket-vs-wall with the split by recording window.

## 6. Padel datasets and repositories

| Resource | Content | Licence | Usable for us? |
| --- | --- | --- | --- |
| PadelTracker100 v2, Zenodo 17020011 [S8], data article [S9] | About 100,000 frames of labels from two 2022 WPT Finals matches (1080p, 30 fps, one camera): ball boxes, COCO-17 poses, homography positions, 40,135 shot frames in six classes (backhand, forehand, smash, serve, dropshot, other). `labels.zip` 69.7 MB + notebook + scripts. Record dated 6 Feb 2025 (v2), files modified 1 Sep 2025. An earlier record (14653706) was described in Research I as a 7.1 GB archive | Labels CC BY 4.0. Video not included (YouTube links) | Yes for label format, hit-timing statistics and ball pre-training, with attribution. Not a validation set for club replays. Shot-frame labels could give an empirical inter-hit gap distribution for professionals, which the literature lacks |
| Decorte et al. dataset [S1] | 99 rallies, 2,377 audio hit windows, 319 hitter labels; 5 h 28 min of video with audio | Not stated; hosted on a university share | Best existing source for training a hit detector; legal status must be clarified with the authors before commercial use |
| Javadiha et al. 2021 [S12] | Annotated foot and hip positions on 240 frames from 24 WPT matches; video by YouTube link | Article CC BY; videos are WPT's | Method reference for foot-point error; not training data |
| Calvanese 2023 thesis [S6] | 9,947 ball-labelled frames from 6 WPT broadcasts | No public release found | Evidence only |
| `Joao-M-Silva/padel_analytics` [S7] | Player tracking, pose, stroke classification, hit prediction, manual 12-keypoint homography; weights on Google Drive | CC BY-NC-SA 4.0 | No (non-commercial, share-alike, 8 GB VRAM, unmeasured) |
| Roboflow Universe [S30] | `padel-ball-detection` (about 21,000 images, listed CC BY 4.0), `padel_court_keypoints` (10 keypoint classes), `padel-field-detection` (keypoints, listed CC BY 4.0), several `padel-detection-*` projects, `padel-wpt-10videos` | As listed in search results; pages returned 403 to the fetcher | Unverified. Most padel sets on Roboflow are frames from WPT broadcasts, so image rights are doubtful even where the labels are CC BY. Inspect by hand before any use |
| Kaggle | Nothing padel-specific with labels was found in this pass | — | — |

Nothing public contains amateur club footage, a neighbouring court through glass, a pause between
points, or a vertical crop. Every one of our hard cases has to be labelled by us.

## 7. Engineering recommendation

Constraints: CPU only, about 1 GB free RAM, 30 s clips, target 2–3 minutes end to end. Today tracking
alone takes 237–440 s (`results.md`), so the first requirement of any design is that it removes
detector work, not adds a model.

### 7.1 (a) Target-court isolation — build first

1. From the valid camera model, build the **court prism**: the 10 x 20 m floor extruded to 2.2 m,
   projected to the image, plus the margins of section 2.2. Crop the detector input to its bounding
   rectangle. This is the isolation step and a speed-up at once: fewer pixels, and the second
   "upscaled far-court" detector pass can be folded into one pass on the crop.
2. Detect and track as now; compute the ground point per box (box bottom; head-projection when the
   box is cut by the frame; "unknown" otherwise).
3. Track-level membership with hysteresis and three states. Only target tracks reach the picker,
   the motion features and hit validation. Unknown tracks are shown to no one and counted.
4. Offline merge of target fragments with constraints (side of net, at most two per side, position
   continuity across the gap at 6 m/s or less), GTA-Link style but without a ReID network.
5. When calibration is invalid: fall back to an image-space court mask from the surface colour and
   wall edges, label every track unknown or target-by-mask, and suppress metric findings.

Alternatives compared: image-space trapezoid overlap (Decorte; simplest, fails for a neighbour seen
through side glass whose box overlaps the trapezoid); ReID clustering (Chaudhury; needs long video
and an extra network); pose ankles (Javadiha; four times better depth accuracy but a second model on
a CPU that cannot afford the first); detector fine-tuned on "player on court" (SportsMOT style; needs
our own labels). Ground-point-in-court with anisotropic margins and voting is the only option that
costs no inference.

Move to something heavier (a pose model on target boxes only, or a fine-tuned detector) only if, on
at least 30 labelled clips from at least 5 recording windows: foreign tracks reach the picker in
more than 1 clip in 20, or more than 5 % of visible target-player time is dropped, **and** the errors
are traced to foot-point error at the far end and not to calibration.

### 7.2 (b) Rally segmentation with explicit states — build second

**Evidence streams** (all computed once per clip):

* *Audio impacts*: onsets on native-rate audio; per onset keep time, level relative to the clip's
  90th-percentile impact, high/low band ratio, rise time, decay. Refractory 0.12 s so that a racket
  hit and the following wall contact both survive.
* *In-court validation of an impact*: decode grey frames at 30 fps and reduced size (no detector);
  within ±0.3 s of the onset compute frame-difference energy inside each target player's interpolated
  box, upper two thirds. An impact is *validated* when one target player shows a burst well above
  that player's own baseline; *contradicted* when the only bursts are in external tracks; otherwise
  *unvalidated*. Record the side (near or far).
* *Alternation*: consecutive validated hits on opposite sides are positive evidence of an exchange
  (Decorte and MonoTrack both exploit alternation).
* *Formation*: one target player behind a service line and nearly still, the diagonal opponent deep,
  for at least 1 s: serve preparation.
* *Collection*: one target player moving at walking speed toward the net, a wall or a corner while
  the other visible players are slow, optionally with a drop in box height (bending).

**States and default parameters** (0.1 s bins; explicit-duration HMM decoded with Viterbi, parameters
set by hand from section 4.3; hysteresis thresholds are the simpler variant to compare against):

| State | Enter when | Stay while | Duration prior | Advice allowed |
| --- | --- | --- | --- | --- |
| preparation | serve formation, no validated impact for 2 s or more | formation holds | 1–20 s (rest is typically 10–20 s, rule ceiling 20 s) | no |
| serve-candidate | first validated impact after preparation, hitter behind the service line | until the next validated impact on the other side or 3 s | 0.5–3 s | serve-specific only |
| play | serve-candidate followed by an opposite-side validated hit within 4 s; or two alternating validated hits within 4 s (clip may start mid-rally) | each next validated or unvalidated-but-loud impact arrives within 4 s; beyond 2.5 s a gap needs movement on the receiving side | 1 hit minimum; typical 2–15 s; mean hit gap 1.25–1.45 s | yes |
| pause | no validated impact for more than 4 s, or contradicted impacts only | — | 5–25 s | no |
| ball collection | collection pattern inside a pause | pattern holds | 3–15 s | no |
| uncertain | evidence conflicts, calibration invalid, target players out of view, or only unvalidated impacts | — | any | no; shown as "unclear" |

Rules that follow from the evidence: a point may consist of one hit (do not require three impulses);
viewing padding is never part of an interval; the whole-clip fallback becomes "uncertain", never
"play"; a clip that opens inside a rally starts in play with a clipped-start flag; impacts attributed
to external tracks never extend play.

Alternatives compared: (1) current audio clustering with a 3.5 s gap and 3-impulse minimum: measured
to bridge pauses (Deep Dive); (2) loudness-relative proposals (`loud_intervals`): fitted on three
clips, untested elsewhere; (3) player-speed cues: AUC 0.15–0.80 with opposite sign across clips
(`results.md`); (4) audio hits clustered then visually filtered (TennisExpert): closest published
analogue, no metric; (5) Decorte's CRNN for hit scores: cheap at inference, needs their data (licence
unclear) or ours; (6) learned temporal models (MS-TCN, E2E-Spot): need hundreds of labelled rallies
from our camera type.

Honest caveat: `results.md` showed that "both sides moved around impacts" labelled an 18 s pause as
corroborated. The validation proposed here is narrower (a motion burst of one target player within
±0.3 s of a specific onset, plus alternation), but it is still unproven. It must beat the measured
baselines on clips that were not used to choose its thresholds before `AUTO_CONFIRM_POINTS` changes.

Move to a learned hit detector (Decorte-size CRNN, about 110k parameters) when, on at least 40
labelled intervals from at least 5 recording windows held out from tuning, the rule-based fusion has
play-interval F1 below 0.8 at temporal IoU 0.5, or more than 2 s of "play" per dead-ball minute, **and**
the error analysis blames hit detection (missed slices, wall hits taken for racket hits) and not
membership. Move to a learned temporal model only after roughly 300 labelled rallies exist; before
that it cannot be validated by venue.

### 7.3 (c) Optional ball candidates — build third, and only as evidence

Classical top-k candidates (frame difference on the stabilised canvas, colour and size gates,
constant-acceleration linking as in WASB's tracker) inside ±0.5 s windows around validated and
unvalidated impacts, target-court image region only. Output is "a moving ball-like candidate crossed
the net region between hit i and hit i+1: yes / no / not visible". It can raise an unvalidated impact
to validated; its absence never lowers anything. No bounce location, no speed.

Alternatives compared: WASB-tennis weights (MIT code, weights unlicensed, one ball per frame);
TrackNetV3 (MIT including checkpoints, badminton shuttle, needs background); TrackNetV2
re-implementations (MIT, would need padel fine-tuning on PadelTracker100 labels plus our own);
`padel_analytics` (excluded by licence).

Move to a heatmap model only if all of these hold:

1. The 30-frame ONNX benchmark shows 0.25 s per frame or less on this laptop, so that 300–450
   windowed frames fit in about 90 s;
2. On the labelled ball set of section 3.3 the pretrained model reaches F1 of at least 0.6 at 4 px on
   the far half without fine-tuning, or at least 0.8 after fine-tuning with a split by recording
   window, and beats the classical baseline by at least 0.2;
3. The downstream ablation (video + audio vs video + audio + ball, same held-out clips) improves
   play-interval F1 or removes false advice. A better trajectory alone is not a reason to ship;
4. The weights' licence is settled in writing.

### 7.4 Order, cost and the labels this needs

| Step | New compute | Expected effect on the 2–3 min target |
| --- | --- | --- |
| Court-prism crop + single detector pass | negative | the main saving; must be measured, since `results.md` could not demonstrate a speed-up on this machine |
| Membership + constraint merge | milliseconds | none |
| Native-rate audio features | under 1 s | none |
| 30 fps grey decode + box motion bursts | about 5–10 s (estimate) | small |
| HMM decode | milliseconds | none |
| Ball candidates in windows | about 5–15 s (estimate) | small |

Minimum labelled set to make any of the "move to heavier model" decisions: 30–40 clips from at least
5 recording windows and 3 venues, each with target-court track labels, play / pause / collection
intervals with uncertain boundaries, and onset classes for about 300 impacts; plus the 1,500-frame
ball set if (c) is pursued. Until that exists, every threshold above is a default, not a result.

## 8. Summary of claims and their status

| Claim | Status |
| --- | --- |
| Zenodo 17020011 is PadelTracker100 v2, labels only, CC BY 4.0, 69.8 MB | read on the record page |
| Decorte: 92 % F1 at 250 ms, deletions 0.13 vs insertions 0.03, pre-cut pro rallies, manual homography | read in the paper |
| Pro pace 0.73–0.80 shots/s; sub-elite rallies 6.5 s and 4.5 strokes; rest 15–25 s | read in the papers or reviews cited |
| No published evaluation of through-glass court membership | negative result of this search, not proof of absence |
| Heatmap ball models cost 2–4.5 min for a dense 30 s pass on this laptop | estimate from operation counts and our YOLOX-s timing; not measured |
| Own-court vs neighbour impacts differ in high-frequency content | hypothesis from propagation evidence; not measured |
| Proposed margins, gap limits and state durations | defaults derived from the cited numbers; untuned |

## 9. What could not be accessed or verified

* PMC article pages returned a bot check; full texts were read through Europe PMC's XML service
  instead (S9, S27, S29, S31, S32, S26).
* Ungureanu et al. 2022 (Italian sub-elite notational analysis): PDF returned 403. Not used.
* Level-comparison study in *Kinesiologia Slovenica* 2017 (recreational vs higher levels): download
  failed. Only the search snippet was seen; no number is taken from it.
* Courel-Ibáñez et al. via the Granada repository: HTML wall; read through Europe PMC instead.
* Sánchez-Alcaraz 2014 and 2021, García-Benítez 2016 and 2018, Muñoz Marín 2016, Carrasco 2011:
  numbers are quoted from the reviews that cite them (S28, S31, S33), not from the originals.
* Roboflow Universe pages: 403. Sizes and licences are from search-result snippets only.
* Huang et al. 2012 (audio-visual tennis hits): abstract only. Baughman et al. 2019 (tennis acoustic
  events): not found.
* Classic HMM play/break papers: not read; no number quoted.
* Piana et al. 2025: text read; the one-third-octave spectra are figures and gave no numbers.
* Calvanese thesis Table 5.4 and the GTA-Link result tables were garbled by text extraction. The
  GTA-Link values were reconciled arithmetically (baseline + stated gain); the Calvanese values are
  approximate.
* ByteTrack, OC-SORT, BoT-SORT, Deep OC-SORT, PnLCalib, E2E-Spot, MonoTrack: PDFs obtained; only the
  passages quoted here were read. Their design summaries in section 2.1 rely on the abstracts and on
  general knowledge of the methods.
* Official TrackNet and TrackNetV2 repositories on the NYCU GitLab: licence not checked. TrackNetV4
  weight availability: not checked. BoxMOT licence: API returned `NOASSERTION`.
* No weight file, dataset archive or the Decorte share's contents were downloaded. "Downloadable"
  means a link is published.
* Kaggle was searched only through general web search.

## 10. Sources

Access date for all: 2026-12-03.

| # | Source | URL | Type |
| --- | --- | --- | --- |
| S1 | Decorte, Slembrouck, Verstockt et al., "Multi-Modal Hit Detection and Positional Analysis in Padel Competitions", CVPRW 2024 | https://openaccess.thecvf.com/content/CVPR2024W/CVsports/papers/Decorte_Multi-Modal_Hit_Detection_and_Positional_Analysis_in_Padel_Competitions_CVPRW_2024_paper.pdf | paper, full text read |
| S2 | Huang et al., "TrackNet", 2019 | https://arxiv.org/pdf/1907.03698 | paper, methods and results read |
| S3 | Tarashima et al., "Widely Applicable Strong Baseline for Sports Ball Detection and Tracking" (WASB), BMVC 2023; repository and model zoo | https://arxiv.org/pdf/2311.05237 ; https://github.com/nttcom/WASB-SBDT ; https://github.com/nttcom/WASB-SBDT/blob/main/MODEL_ZOO.md | paper + repo (LICENSE.md, GET_STARTED.md read) |
| S4 | TrackNetV3 repository (Chen & Wang) | https://github.com/qaz812345/TrackNetV3 | repo README |
| S5 | Raj et al., "TrackNetV4: Enhancing Fast Sports Object Tracking with Motion Attention Maps", 2024 | https://arxiv.org/pdf/2409.14543 | paper, results table read |
| S6 | Calvanese, "Ball Tracking in Padel Videos Using Convolutional Neural Networks", MSc thesis, Univ. Bologna 2023 | https://amslaurea.unibo.it/id/eprint/29968/1/thesis.pdf | thesis, dataset and results sections read |
| S7 | `padel_analytics` repository | https://github.com/Joao-M-Silva/padel_analytics | repo README + LICENSE |
| S8 | PadelTracker100 v2, Zenodo | https://zenodo.org/records/17020011 | dataset record |
| S9 | PadelTracker100 data article, Data in Brief 2026 (PMC12926558) | https://doi.org/10.1016/j.dib.2026.112546 | paper, full text via Europe PMC |
| S10 | TennisCourtDetector repository | https://github.com/yastrebksv/TennisCourtDetector | repo README + GitHub API licence field |
| S11 | Wennerblom & Arronet, "Padel court detection system", BSc thesis, Jönköping 2023 | https://www.diva-portal.org/smash/get/diva2:1770685/FULLTEXT01.pdf | thesis, method and results read |
| S12 | Javadiha et al., "Estimating Player Positions from Padel High-Angle Videos", Sensors 21(10):3368, 2021 | https://www.mdpi.com/1424-8220/21/10/3368 | paper (first 100k characters) |
| S13 | Gutiérrez-Pérez & Agudo, "PnLCalib: Sports Field Registration via Points and Lines Optimization" | https://arxiv.org/pdf/2404.08401 | paper, abstract and introduction only |
| S14 | Cui et al., "SportsMOT", ICCV 2023 | https://arxiv.org/pdf/2304.05170 | paper, dataset and benchmark read |
| S15 | Zhang et al., "ByteTrack" | https://arxiv.org/pdf/2110.06864 ; https://github.com/FoundationVision/ByteTrack | paper (not re-read) + licence |
| S16 | Cao et al., "Observation-Centric SORT" | https://arxiv.org/pdf/2203.14360 ; https://github.com/noahcao/OC_SORT | paper (not re-read) + licence |
| S17 | Aharon et al., "BoT-SORT" | https://arxiv.org/pdf/2206.14651 ; https://github.com/NirAharon/BoT-SORT | paper (not re-read) + licence |
| S18 | Maggiolino et al., "Deep OC-SORT" | https://arxiv.org/pdf/2302.11813 ; https://github.com/GerardMaggiolino/Deep-OC-SORT | paper, abstract and ablation headings + licence |
| S19 | Sun et al., "GTA: Global Tracklet Association for Multi-Object Tracking in Sports" | https://arxiv.org/pdf/2411.08216 ; https://github.com/sjc042/gta-link | paper, method and results + licence |
| S20 | Chaudhury & Kimura, "Unsupervised Temporal Feature Aggregation for Event Detection in Unstructured Sports Videos", 2020 | https://arxiv.org/pdf/2002.08097 | paper, method and results |
| S21 | "TennisExpert: Towards Expert-Level Analytical Sports Video Understanding" | https://arxiv.org/pdf/2603.13397 | paper, data pipeline and appendix |
| S22 | Ghosh et al., "SmartTennisTV: Automatic indexing of tennis videos", 2018 | https://arxiv.org/pdf/1801.01430 | paper, rally segmentation section |
| S23 | Liu & Wang, "MonoTrack", CVPRW 2022 | https://arxiv.org/pdf/2204.01899 | paper, hit-detection section |
| S24 | Hong et al., "Spotting Temporally Precise, Fine-Grained Events in Video" (E2E-Spot), ECCV 2022 | https://arxiv.org/pdf/2207.10213 | paper, introduction only |
| S25 | Huang, Cox, Zhou, Xie, "Detection of ball hits in a tennis game using audio and visual information", 2012 | https://pure.nwpu.edu.cn/en/publications/detection-of-ball-hits-in-a-tennis-game-using-audio-and-visual-in/ | abstract only |
| S26 | "Tennis Timing Assessment by a Machine Learning-Based Acoustic Detection System: A Pilot Study", J. Funct. Morphol. Kinesiol. 2025 (PMC11843912) | https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11843912/ | paper, via Europe PMC |
| S27 | Martín-Miguel et al., "Game Dynamics in Professional Padel: Shots Per Point, Point Pace and Technical Actions", Sports 12(8):218, 2024 (PMC11359520) | https://www.mdpi.com/2075-4663/12/8/218 | paper, via Europe PMC |
| S28 | Lupo et al., "Effect of gender and match outcome on professional padel competition", RICYDE 14(51):29–41, 2018 | https://www.redalyc.org/journal/710/71055516004/71055516004.pdf | paper |
| S29 | Courel-Ibáñez, Sánchez-Alcaraz, Cañas, "Game Performance and Length of Rally in Professional Padel Players", J. Hum. Kinet. 55:161–169, 2017 (PMC5304268) | https://pmc.ncbi.nlm.nih.gov/articles/PMC5304268 | paper, via Europe PMC |
| S30 | Roboflow Universe padel projects | https://universe.roboflow.com/awecesar/padel-ball-detection-i1vvv ; https://universe.roboflow.com/general-pmycw/padel_court_keypoints ; https://universe.roboflow.com/moin-exnkz/padel-field-detection | dataset pages, not accessible (403); search snippets only |
| S31 | Systematic review of padel match analysis, J. Hum. Kinet. (PMC10694705) | https://pmc.ncbi.nlm.nih.gov/articles/PMC10694705/ | review, via Europe PMC |
| S32 | Paulauskas et al., "Padel vs. tennis doubles: a comparison of performance demands and game attributes", Front. Sports Act. Living 2025 (PMC12213881) | https://www.frontiersin.org/journals/sports-and-active-living/articles/10.3389/fspor.2025.1540424/pdf | paper, via Europe PMC |
| S33 | Mellado-Arbelo & Baiget, "Activity profile and physiological demand of padel match play: a systematic review", Kinesiology 54(1):51–61, 2022 | https://hrcak.srce.hr/file/397460 | review |
| S34 | Piana, Tonetti, Garcia, Milesi, "Acoustic characterisation of the noise emitted by a padel court", Rivista Italiana di Acustica | https://journals.francoangeli.it/index.php/ria/article/download/21012/3801/103345 | paper, text only |
| S35 | The Padel Paper, summary of consultant noise measurements | https://thepadelpaper.com/padel-noise-martin-higgins-research/ | industry article, search snippet only |
| S36 | Gossard et al., "Sound-Based Spin Estimation in Table Tennis: Dataset and Real-Time Classification Pipeline" | https://arxiv.org/pdf/2409.11760 | paper, method and results |
| S37 | Manvell et al., "Pickleball and Padel Noise Assessment Methodology Review", Forum Acusticum / Euronoise | https://dael.euracoustics.org/confs/fa2026/data/articles/000451.pdf | paper, skimmed; no number used |
