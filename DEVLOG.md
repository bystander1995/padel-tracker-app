# Video beta devlog

Short notes on decisions and known limitations. Newest first.

## 2026-12-17 (afternoon): Ready for the first real trial (Sat 19 Dec)

Harry's workflow: upload from the phone → analyse in Colab → pick highlights → report and clips to Drive → delete the original.
Built everything except automatic processing (he starts Colab himself).
- **Rallies-only video with a time map.** `<video>_rallies_only.mp4` plus `rallies_video.json` (file name, fingerprint, and for each point
  where it was in the original and where it is in the new video). It's embedded in `analysis.json` as `ralliesVideo`.
- **Playback from either video.** The app recognises the rallies-only file by fingerprint (or by name) and maps times through the segments
  (`src/video/ralliesVideo.ts`), so markers, tags and the mini-map line up. A gap between points maps to the start of the next one.
- **☆ Star** on each point (an optional `starred` field on point tags, in the separate video DB, so no migration), plus a "★ Starred" filter and gold timeline marks.
- **Save tags to Drive** writes `<video>.courtlog-app.json` (who's who, match details, every point's tags and star). It's shared via the phone share sheet, or downloaded.
- **Second step in the pipeline** (`finish`, run by `batch` and Colab step 6): `match_report.pdf` covers all four players for the whole match and points only
  (overview, 2×2 heatmaps, zones, point lengths, timeline, point list), along with one clip per starred point and `highlights_reel.mp4`. It cuts
  from the original if that's still there, otherwise from the rallies-only video, so the original can be deleted. The report is redone when the app file is newer.
- **Limitation:** the clips are re-encoded with ffmpeg (on Colab's CPU), so a long reel takes a few minutes.

## 2026-12-17 (later): All phases built, ahead of a real-clip test (Harry's call)

**Changes of direction agreed with Harry**
- **Mobile-first, using Google Drive + Colab.** Harry is often away from his PC and agreed to video going to *his own* Google Drive.
  Processing runs in Google Colab under his account (`pipeline/colab/CourtLog_Video.ipynb`), which reads `MyDrive/CourtLog/` and writes `CourtLog/results/<video>/`. No other service is involved.
- **Calibration happens on the phone.** In the beta app, *More → Prepare a match video*: pick a frame, tap 4 or more court points, and share the `.calibration.json` to Drive. The TypeScript homography (`src/video/court.ts`) matches the Python one. If the phone decodes the video at a different size, the pipeline rescales the points.
- **All phases built before the first real test**, at Harry's request. The thresholds below are first guesses and need tuning on his footage.

**Phase 2: storing video results (changed from the plan)**
- Video data goes in a **separate IndexedDB database** (`<match db>-video`, so `court-log-video-beta-video` in the beta), not in new tables in the match database. The match database schema stays at version 1, so there's no migration and nothing that can touch match records. A test checks this.
- Re-importing an analysis keeps the old record (marked `supersededBy`) and copies point tags onto the new one. Removing an analysis is a soft delete. The video backup export merges and never overwrites.
- `analysis.json` holds summary stats, own-half heatmaps, rally and shot lists, player thumbnails and 2 Hz positions for the mini-map (about 30 KB for a short clip, roughly 1 MB for a 90-minute match).

**Phase 3: rallies**
- Ball strikes come from the soundtrack: a 1.5 kHz high-pass filter, then a peak needs a sudden rise of at least 6 dB and to sit at least 12 dB above the running 2 s median.
- Strikes are grouped into a rally when gaps are 3.5 s or less and there are at least 3 strikes. Rallies are padded by 1.5 s each side.
- A group is thrown out if the players on this court averaged under 0.8 m/s, which filters out sounds from the next court.
- Without sound, it falls back to movement only: a team speed of 1.4 m/s or more for at least 4 s.
- The "rallies only" video is cut with ffmpeg and re-encoded, so the cuts are clean.

**Phase 4: shots and ball**
- **Hitter:** shots always alternate between the teams, so for each rally it picks the side order that best fits wrist speed (plus closeness to the ball, when the ball is tracked), then the more active player on that side.
- **Shot type** is a rule-of-thumb guess and is labelled as one in the app. First shot from behind the service line = serve. A wrist above the head = smash (within 5 m of the net) or bandeja/víbora. Within 4 m of the net = volley. Otherwise forehand or backhand, from which side of the hips the racket wrist is on. That depends on handedness (`label --left-handed`) and on whether the player faces the camera. With ball tracking, a ball that climbs more than 25% of the frame within 1 s = lob.
- **Ball model:** a small TrackNet-style U-Net (3 frames in, heatmap out, original code). It's trained in Colab with PyTorch, which Colab already has, on PadelTracker100, then exported to ONNX, so running it needs no PyTorch. A ball turn near a player counts as a hit, a turn far from everyone is a bounce or the glass, and strike sounds are kept even when the ball is hidden.

**Playback**
- The video plays from the file on the phone and is never stored in the app. A fingerprint check (same algorithm as the pipeline, tested against it) warns if it's a different file.
- The timeline shows points (green = won, red = lost) and last-shot ticks (yellow = yours). There are next and previous point buttons, a "points only" mode, a live mini-map, quick tags (won/lost; winner, forced or unforced error; who played the last shot), and filters such as "my winners".

**Known limitations (in addition to the ones above)**
- None of this has met real footage yet. The first real run will need tuning.
- Shot types and ball tracking from a baseline tripod will be rough until the model is fine-tuned on some of Harry's own labelled clips. PadelTracker100 is filmed from a broadcast angle.
- Colab's free tier can disconnect. Detection is cached in 5-minute chunks in Drive, so running it again resumes.
- Who won each point is tagged by hand, because detecting it reliably isn't realistic.

## 2026-12-17: Phase 1 pipeline (calibration, tracking, stats)

**Decisions**
- **Python pipeline in `pipeline/`**, run on the PC. The phone app imports a small `analysis.json` later (phase 2).
- **rtmlib (YOLOX + RTMPose on ONNX Runtime)** instead of Ultralytics. It's Apache-2.0 rather than AGPL, it doesn't need PyTorch, and on Windows it can use any GPU through DirectML. Harry agreed.
- **Court coordinates:** x 0–10 m from the left wall, y 0–20 m from the near (camera) baseline, net at y = 10.
- **Calibration** takes any 4 or more of 13 ground landmarks (corners, service-line ends and Ts, net ends), because from behind the baseline the near corners are often out of view. It uses a least-squares normalised DLT, shows the reprojection error and saves an overlay picture to check against.
- **Detection runs only inside the court area** (plus margin and head room), so small far-court players get more pixels.
- **Feet position** = mid-ankle (nudged 20% towards the box bottom), or the box bottom-centre if the ankles aren't visible.
- **Tracking:** four fixed identity slots instead of a general tracker, because padel always has exactly four players. Detections are matched with the Hungarian algorithm using predicted court position plus a shirt-colour histogram, and the search radius grows while a player is unseen. Anything with feet more than 1.5 m outside the court is ignored (reflections, spectators, the next court).
- **Changes of ends** are found when 3 or more players cross the net within 45 s and stay on the new side for at least 5 s. Each one gets a before/after picture, and `courtlog-video swap` fixes any mix-up. Corrections are stored separately and never edit the cached tracks.
- **Zones** (Harry agreed): net = within 4 m of the net, back = behind the service line (6.95 m), transition = in between.
- **Distance:** gaps of 1 s or less are filled in. The track is smoothed with a 1 s Savitzky-Golay filter. Distance only counts once you've moved 0.2 m from the last counted point, and steps faster than 8 m/s are dropped. Without the 0.2 m rule, detection jitter while standing still added about 15–35 m a minute in tests.
- **Average position and heatmap** are folded onto your own half, so changing ends doesn't split them. They're measured from your left wall and your own baseline.
- **Caching:** detections are saved in 5-minute chunks, so a stopped run resumes. A test clip range gets its own cache file.

**Known limitations**
- Tested only on synthetic video with a fake detector so far.
- Constant camera position is assumed. If the tripod moves, calibrate again.
- Very similar kit (e.g. everyone in white) makes ID swaps more likely. The change-of-ends check picture is the safety net.
- Stats cover the whole analysed range, dead time included, until rally detection (phase 3) exists.
- Variable-frame-rate phone video: timestamps come from the decoder, but seeking may be slightly off.
