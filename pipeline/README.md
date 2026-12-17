# courtlog-video: local padel video analysis

Turns a match video, filmed from behind one baseline, into court positions, distance, net/back
time and heatmaps. Everything runs on your own computer. Videos, models and results are never
committed or uploaded.

## Easiest: from your phone, with Google Drive + Colab

1. Film the match. In the beta app: **More → Prepare a match video**, then tap the court points and **Save calibration file** → share to Drive.
2. Put the video and its `.calibration.json` in **My Drive → CourtLog**.
3. Open [`colab/CourtLog_Video.ipynb`](colab/CourtLog_Video.ipynb) in Google Colab
   (`https://colab.research.google.com/github/bystander1995/padel-tracker-app/blob/video-beta/pipeline/colab/CourtLog_Video.ipynb`),
   choose a T4 GPU and **Run all**.
4. In the beta app: **More → Video analyses → Import analysis.json** (from `CourtLog/results/<video>/`).
5. Watch it in the app (with the original or the shorter `<video>_rallies_only.mp4`), tag points and **☆ Star** the ones you
   want as clips. Tap **Save tags to Drive** and put `<video>.courtlog-app.json` in `CourtLog`.
6. **Run all** in Colab again. You get `match_report.pdf` (all four players, whole match and points only) and
   `highlights/`: one clip per starred point plus `highlights_reel.mp4`.

Once the rallies-only video exists you can delete the original: playback, the report and highlights all work from it.

## On a PC instead (Windows, PowerShell, once)

You need Python 3.10–3.13 from python.org.

```powershell
cd court-log-video\pipeline
py -m venv .venv
.venv\Scripts\Activate.ps1
pip install -e ".[detect,dev]"
# Choose ONE way of running the models:
pip install onnxruntime-directml   # any graphics card on Windows (recommended)
# pip install onnxruntime-gpu      # NVIDIA, with CUDA installed
# pip install onnxruntime          # CPU only (slower)
```

The first run downloads about 100 MB of model files from OpenMMLab into rtmlib's cache folder.

## Use

Keep match videos **outside** the repo folder (for example `Videos\Padel\`). Results go in a folder
next to the video called `<video name>.courtlog\`.

```powershell
courtlog-video calibrate  match.mp4                 # click court points in a window (S = skip one)
courtlog-video track      match.mp4 --start 5:00 --end 7:00   # try a 2-minute piece first
#   -> look at players.jpg (and any changeover_N.jpg)
courtlog-video label      match.mp4 --me 1 --partner 2
courtlog-video swap       match.mp4 --at 34:10 --ids 1 3     # only if two IDs got mixed up
courtlog-video stats      match.mp4
courtlog-video annotate   match.mp4 --duration 60
```

Or do it all at once: `courtlog-video run match.mp4`, or a whole folder: `courtlog-video batch <folder>`.

After tagging in the app: `courtlog-video finish <results folder> --app-data match.courtlog-app.json`
(the PDF report and highlight clips; `batch` does this automatically for any `*.courtlog-app.json` in the folder).
The report needs matplotlib: `pip install -e ".[report]"`.

Other commands: `rallies`, `shots`, `export-rallies` (needs ffmpeg), `ball --model ballnet.onnx`, and
`train-ball` (needs PyTorch; easiest in Colab).

Outputs: `analysis.json` (summary for the app), `heatmap_*.png`, `tracks.csv`, `annotated.mp4`,
`<video>_rallies_only.mp4` with `rallies_video.json` (its time map), `calibration_check.jpg`, `players.jpg`,
and after the second step `match_report.pdf` and `highlights/`.

## Tests

`pytest` (from `pipeline/`). It covers the homography, distance, smoothing, zones, heatmaps, the
tracker and a full run on a synthetic video.
