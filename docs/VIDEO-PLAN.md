# Court Log Video BETA: feature plan

Status: **approved 2026-12-17 and built** (all phases, before a real-clip test, at Harry's request). Two changes from the text below: processing runs in Google Colab from Harry's Google Drive, and video data uses its own database instead of new tables. See [DEVLOG.md](../DEVLOG.md). Nothing below is built yet except the safety setup
described in [VIDEO-BETA.md](VIDEO-BETA.md).

## 1. Shape of the system

```
phone video (.mp4) ──► Python pipeline on your PC (CLI) ──► analysis folder (outside git)
                                                             ├─ cache/  per-frame detections, tracks
                                                             ├─ annotated.mp4
                                                             └─ <match>.analysis.json  (small summary)
                                                                      │
                                       beta app: "Attach analysis to match" ◄┘  (import, like a backup)
```

* The phone app can't run detection models on a 90-minute video, so the pipeline runs on your PC.
  The app never talks to the internet for this: you import the summary file into the beta, the same way
  you'd import a backup.
* The pipeline lives in `pipeline/` in the same repo (its own Python package, `courtlog_video`), with a CLI:
  `courtlog-video calibrate | track | label | stats | rallies | export-rallies | run-all`.
* Every stage caches its output in the analysis folder, keyed by a hash of the video and the stage's settings,
  so re-running stats doesn't re-run detection.
* Later, `courtlog-video serve` could start a localhost-only page so the app can trigger runs and show
  progress. That isn't in phase 1.

## 2. Phases

### Phase 1: calibration, player tracking, my stats (end to end on a short clip)
1. **Calibration.** An OpenCV window shows a frame and you click the court corners. Court coordinates are
   metres, x 0–10 across, y 0–20 along, with the net at y = 10. The homography comes from `cv2.findHomography`.
   * From behind one baseline, the two near corners are often hidden or outside the frame. So you can click
     any 4 or more known points instead (corners, the service-line "T"s, the net posts), which gives a better fit.
     The tool shows the reprojection error and redraws the court lines on the frame so you can check it.
   * Automatic line detection comes later, as a suggestion you then confirm.
2. **Detection and pose.** These find people and their keypoints for each frame. The model choice is still
   open (see §4). Feet position = average of the two ankle keypoints, or the bottom-centre of the box if the
   ankles aren't visible. That point is mapped through the homography into court metres.
3. **Filtering.** Reflections in the glass, spectators and people on the next court are dropped if their feet
   fall outside the court plus a 1.5 m margin. At most 2 players are kept per half.
4. **Tracking with stable IDs.** ByteTrack links detections frame to frame. Because there are always
   exactly 4 players, two per side of the net, a second pass merges broken tracks into 4 identities. It uses
   which side of the net, left or right, and a shirt-colour signature.
   * **Changing ends:** in padel you switch sides on odd games, and that's where IDs usually go wrong. The
     tool spots each changeover (everyone crossing the net) and matches players by shirt colour. Then it shows
     you a short review: a thumbnail of each player before and after, which you confirm or swap.
   * **Labelling:** you pick "me" and "partner" once, from thumbnails.
5. **Stats for "me"** (and for the other three, since it costs nothing):
   * Distance covered: court-metre track, smoothed (Savitzky-Golay), with jumps faster than 8 m/s dropped as
     tracking errors.
   * Average position, and a heatmap on your own half in 0.5 m cells, saved as a PNG and as a small grid in
     the JSON so the app can draw it.
   * Zones: % of time at the net, in transition and at the back. Proposed lines: **net = within 4 m of the
     net**, **back = behind the service line (6.95 m from the net)**, transition = in between.
     Tell me if you think of these differently.
   * Until phase 4 exists, stats cover the whole video. After that they can be limited to rallies only.
6. **Output:** an annotated sample video (court overlay, boxes with ID and name, mini-map) plus the stats.

### Phase 2: attach to a match in the beta app
New Dexie tables in a **new** `db.version(2)` block (the existing tables are never touched):
`videoAnalyses` (id, matchId, createdAt, source file name, settings, summary stats, heatmap grid,
schemaVersion). Big per-frame data stays in the analysis folder on your PC. Only the small summary goes
into the app. A snapshot is taken before the upgrade. The migration only adds tables, so undoing it means
dropping them, and a test proves the old data reads the same before and after. Backups gain an optional
`videoAnalyses` list, and older backups still import. **I'll ask before this step** because it changes
storage.
UI: a "Video" section on a match, showing the heatmap, zone bars, distance and average position.

### Phase 3: rallies vs dead time, and a "rallies only" video
Detecting rallies without a ball tracker uses two cheap signals:
* **Audio:** ball strikes are sharp, regular bangs. Detecting onsets in the soundtrack is cheap and works
  surprisingly well.
* **Movement:** during a rally all 4 players are moving fast. Between points they walk and stand near the
  serve positions.
These are combined, with padding of about 1.5 s before and 1 s after. The rally list goes in the JSON. The
trimmed video is made with **ffmpeg** (installed separately on your PC, called as a program, never added to
the repo). Ball tracking in phase 4 can later tighten the edges of each rally.

### Playback with markers (grows with each phase)
A player in the beta app that plays the match video with a timeline of markers you can tap to jump to.
* **Video stays on the device.** You pick the video file on your phone or PC each time (or once, where the
  browser lets the app remember it). It's played straight from that file and never copied into the app's
  database or uploaded. The markers come from the analysis summary, matched to the video by file name, length
  and a quick fingerprint.
* **After phase 1:** an optional mini-map of the court under the video, showing all 4 players live.
* **After phase 3:** markers for every point start and end. Buttons for next and previous point, a
  "rallies only" mode that skips dead time, and point numbers on the timeline.
* **After phase 4:** markers for each shot (hitter and rough type) and the **last shot of each point**.
* **Who won the point / winners vs errors:** working that out automatically is unreliable (it depends on
  the ball's second bounce and the glass). So each point gets quick tag buttons: *won / lost*, and
  *winner / forced error / unforced error*, with the detected last shot pre-filled as a suggestion. Tags are
  saved in the beta's own tables, linked to the match, and you can filter by them, e.g. "show my winners".

### Phase 4 (later): ball tracking and shots
A TrackNet-style ball model. The hitter = the player nearest the ball when its direction changes. Shot type
comes from pose features plus court position (a smash or bandeja is overhead, a volley is near the net,
a serve comes after a dead period). I'll check model licences at that point. PadelTracker100 is used for
testing and fine-tuning, with the caveat that it's filmed from a TV-style angle, not a baseline tripod, so
we'd want some of your own clips labelled too.

## 3. Licences and reuse
| Thing | Licence | How we'd use it |
|---|---|---|
| Joao-M-Silva/padel_analytics | **CC BY-NC-SA 4.0** (non-commercial, share-alike) | Ideas only. **Don't copy code**: the share-alike and non-commercial terms would carry over to your repo. Credited in README as inspiration. |
| PadelTracker100 (Zenodo 14653706) | CC BY 4.0 | Testing and fine-tuning. Downloaded outside the repo. Credited in README. |
| Ultralytics YOLO | AGPL-3.0, including trained weights | Option A in §4 |
| RTMDet / RTMPose via rtmlib | Apache-2.0 | Option B in §4 |
| ByteTrack | MIT | Tracking (either option) |
| OpenCV | Apache-2.0 | Calibration, video I/O |

Your repo currently has **no licence file**, so legally nobody else may reuse it. I'd add one when we go
public (MIT for the app, unless we pick Ultralytics, in which case at least `pipeline/` must be AGPL-3.0).

## 4. Open decision: detection and pose library
* **A. Ultralytics YOLO-pose + ByteTrack**, as you suggested. Most popular, easiest to fine-tune. Needs
  PyTorch (a 2–3 GB install). AGPL-3.0: fine for a public personal project, but the pipeline must be
  AGPL and any model you fine-tune is AGPL too.
* **B. rtmlib (RTMDet + RTMPose) on ONNX Runtime + ByteTrack.** Apache-2.0, no PyTorch, a much smaller
  install. Accuracy is similar or better for pose. On Windows, ONNX Runtime can use **any** graphics card
  through DirectML (NVIDIA, AMD, Intel), and CUDA if you have NVIDIA. Fine-tuning is harder, but phase 1
  doesn't need it.
* **My recommendation: B** for phases 1–3. It's lighter and keeps the licensing simple. Phase 4 will need
  PyTorch anyway for the ball model, and we can revisit then.

## 5. Speed on a normal PC (rough guesses, to be measured)
Detection and pose don't need every frame. Running at 10 fps and interpolating between frames is plenty for
positions. On CPU only, a 90-minute match will probably take 1–3 hours in the background, with a progress
bar. With a decent GPU it should take 10–30 minutes. Results are cached, so it's a one-off per video.

## 6. How I'll test without your video leaving your PC
* Unit tests for the maths (homography round-trips, distance, smoothing, zone %, heatmap) using made-up
  tracks with known answers.
* While I develop, I test on public PadelTracker100 frames in my own workspace (never committed).
* Your own match videos stay on your PC. Agreed: I run the CLI there through a remote session. Either way the video is never uploaded anywhere.

## 7. Working agreements
`DEVLOG.md` for decisions and known limitations. Tests and a commit to `video-beta` after each phase, plus a
sample output. No merging. At the end you get a merge plan (fresh backup of the real data, tested reversible
migration) and I wait for your OK.
