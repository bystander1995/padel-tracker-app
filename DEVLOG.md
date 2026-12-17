# Video beta devlog

Short notes on decisions and known limitations. Newest first.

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
- So far it has only been tested on a synthetic video with a fake detector. The first real clip is next.
- Constant camera position is assumed. If the tripod moves, calibrate again.
- Very similar kit (e.g. everyone in white) makes ID swaps more likely. The change-of-ends check picture is the safety net.
- Stats cover the whole analysed range, dead time included, until rally detection (phase 3) exists.
- Variable-frame-rate phone video: timestamps come from the decoder, but seeking may be slightly off.
