# Padel Performance (Court Log)

A mobile-first app for logging padel matches and seeing how you're playing. It installs to your phone's home screen, works fully offline, and keeps your data on your device.

**Live app:** https://bystander1995.github.io/padel-tracker-app/ (once GitHub Pages is switched on, see [Deployment](#deployment)).

## What it does

- **Log match**: a bottom sheet that opens from the big **Log match** button on every tab. You set the date, sets played and won (a live preview shows something like "2–1 (Win)"), hours, opponent rating, your own performance rating, and optionally a partner and notes. The last match's sets, hours and partner are filled in for you, so logging takes very few taps.
- **Dashboard**:
  - A scoreboard with your record and **set win %**.
  - All-time stats, personal bests and recent form.
  - Win rate against each opponent rating you've logged.
  - Stats for each partner.
  - A performance trend chart.
  - Your match history, with edit and delete (delete has Undo).
- **More**:
  - A month-by-month summary with hours targets.
  - A fatigue vs performance chart, and a rest vs performance chart.
  - Rating mismatches.
- **Calories**: estimates for the current month, with an "on pace for" figure, plus a 12-week history (weeks start on Monday). Every figure is labelled as an estimate.
- **Share**: makes a square PNG stats card, and uses your phone's share sheet where it can.
- **Settings** (gear icon): shows whether storage is protected, and holds backup, import, restore from snapshot, recently deleted, weight, demo data and clear all data.

Results work like this: a **win** means more sets won than lost, a **loss** means fewer, and a **draw** means equal. Draws are their own category, and they break win and loss streaks. A missing rating is stored as *no rating* (never a default). It shows as "—" and is left out of every average and chart. Dates are always shown and read in UK format.

## Data retention design

Not losing data is the top priority, so the storage layer was built and tested before any screens.

| Safeguard | How it works | Code |
|---|---|---|
| Durable storage | IndexedDB through Dexie, never localStorage alone. `navigator.storage.persist()` is requested on first run, and Settings shows "Storage protected: yes/no". | `src/data/db.ts`, `src/data/persist.ts` |
| One write path | Every change goes through `Store`. It validates, stamps `createdAt`/`updatedAt`/`schemaVersion`, and takes snapshots. | `src/data/store.ts` |
| Schema versioning | Every record and every backup file carries `schemaVersion`. On start, older stored data is snapshotted and then migrated step by step. Data from a *newer* app version is never touched. | `src/data/migrations.ts` |
| Rolling snapshots | A full copy goes into a separate table before import, clear all, delete, migration, snapshot restore and demo data, and once a day when the app opens (skipped if nothing changed). The last 30 are kept. You can restore any of them from Settings. | `Store.takeSnapshot`, `Store.dailySnapshot` |
| No hard deletes | Deleting sets `deletedAt` and shows Undo. **Recently deleted** lets you restore for 30 days. After that the record still stays in the database and in backups. | `Store.deleteMatch` |
| Backup | One tap downloads `padel-performance-backup-YYYY-MM-DD.json` (everything) and `padel-performance-matches-YYYY-MM-DD.csv`. | `src/data/backup.ts` |
| Reminders | A dashboard banner appears when it has been more than 14 days, or 10 or more new matches, since the last backup. | `src/data/reminders.ts` |
| Import | Takes the app's own JSON (merge or replace) or a CSV/pasted rows from Google Sheets. It always shows a preview first (new, duplicates skipped, invalid skipped, with reasons), and takes a snapshot before writing. Duplicates are matched on date + hours + sets played + sets won + opponent rating. | `src/data/backup.ts`, `src/data/csvImport.ts` |
| Clear all | You must type `DELETE`. A backup downloads automatically first, and a snapshot is kept. | `SettingsScreen.tsx` |
| Sync (future) | A `SyncProvider` interface with a no-op implementation. The steps for adding Google Drive or a Gist are in the file. | `src/data/sync.ts` |

Tests cover storage, snapshots, migrations (including old-format fixtures), soft delete and restore, and round trips. Exporting and then importing reproduces identical data.

### Changing the data format later

1. Bump `CURRENT_SCHEMA_VERSION` in `src/domain/types.ts`.
2. Add a migration `{ from: N, to: N + 1, up }` to `MIGRATIONS` in `src/data/migrations.ts`. Carry unknown fields forward and never drop data.
3. Add a fixture at the old version in `fixtures/`, plus a test that migrates it.
4. If you need a new IndexedDB index, add a new `this.version(n)` block in `src/data/db.ts`. Never edit an existing block.

## Importing from Google Sheets

Export your sheet as CSV (File → Download → CSV), or copy the rows (including the header row) and paste them into **Settings → Import**.

- Columns are recognised by their header. You need a date, hours, sets won, and either sets played or sets lost. The app also picks up opponent rating ("Avg opponent", "Opponent rating"), personal rating ("Avg personal", "Performance"), partner and notes. Other columns are ignored.
- Dates are read as **DD/MM/YYYY** or **DD/MM/YY**. ISO `YYYY-MM-DD` and "15 Dec 2026" also work. US-style dates are never assumed.
- Blank rating cells become *no rating*. Rows with a rating of 0, a future date, more sets won than played, or hours of 0 or less are skipped, and the preview lists each one with its reason.
- Ratings that aren't on the usual steps (for example an average like 4.25) are kept as they are, and the preview flags them.

See `fixtures/sample-import.csv` for an example. The tests use it too.

## Development

You need Node 22 or later.

```bash
npm install
npm run dev        # local dev server at http://localhost:5173/padel-tracker-app/
npm test           # run the tests once
npm run build      # type-check and build into dist/
npm run preview    # serve the built app, including the offline service worker
```

Code layout:

- `src/domain/`: pure logic (types, match rules, UK dates, stats, calories, demo data).
- `src/data/`: the database, `Store`, migrations, backup and import, reminders, sync interface.
- `src/ui/`: React screens and components.

Icons are drawn from `public/favicon.svg`. To regenerate the PNGs, run `NODE_PATH=$(npm root -g) node scripts/make-icons.mjs` (this needs Playwright).

## Deployment

The workflow in `.github/workflows/deploy.yml` runs the tests on every pull request. When something is merged into `main`, it tests, builds and publishes the site to GitHub Pages.

**One-time setup:**

1. On GitHub, open the repository and go to **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Merge the pull request (or push to `main`). Then watch the **Actions** tab. When the run turns green, the site is live at `https://bystander1995.github.io/padel-tracker-app/`.

The Vite `base` is set to `/padel-tracker-app/`, which is the repository name. If you rename the repository, the workflow picks up the new name automatically.

Free GitHub Pages needs a public repository. That's fine here, because your match data is never in the repository. It only ever lives on your phone and in the backup files you download.

## Installing on your phone

**Android (Chrome):** open the live link, tap the **⋮** menu, then tap **Add to Home screen** (or **Install app**), and confirm. Open it once while you're online; after that it works offline.

**iPhone (Safari):** open the link, tap **Share**, then tap **Add to Home Screen**. Note that iOS can clear website data from apps you haven't used for a few weeks, so keep regular backups.

Installing also makes it more likely that the browser marks the storage as protected.

## Updates

When a new version is published, the app shows **"A new version of the app is ready"** with an **Update** button. Updating never touches your data. If the stored data format changes, the app takes a snapshot and then migrates the data automatically.

See [docs/QA-CHECKLIST.md](docs/QA-CHECKLIST.md) for the manual test checklist.

## Video analysis beta (branch `video-beta`)

A separate beta build plus a Python pipeline that turns a match video into court positions, distance,
net/back percentages, heatmaps, rallies and shots, with marker playback in the app. It never uses the
real app's data. Video goes only to your own Google Drive, where Google Colab processes it under your account.
See [docs/VIDEO-BETA.md](docs/VIDEO-BETA.md), [docs/VIDEO-PLAN.md](docs/VIDEO-PLAN.md),
[pipeline/README.md](pipeline/README.md) and [DEVLOG.md](DEVLOG.md).

### Credits and licences of things the video pipeline uses

| What | Licence | How it's used |
|---|---|---|
| [rtmlib](https://github.com/Tau-J/rtmlib) | Apache-2.0 | Runs the detection and pose models (installed with pip, not copied) |
| [RTMPose](https://github.com/open-mmlab/mmpose/tree/main/projects/rtmpose) and YOLOX models from OpenMMLab | Apache-2.0 | Pose and person-detection weights, downloaded on first run to rtmlib's cache, never committed. The pose model was trained on public datasets (COCO and others), which have their own terms |
| [YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) | Apache-2.0 | Person detector architecture |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | MIT | Runs the models on CPU or GPU |
| [OpenCV](https://opencv.org/) | Apache-2.0 | Video reading and writing, drawing, calibration window |
| NumPy, SciPy | BSD-3-Clause | Maths |
| [ByteTrack](https://github.com/ifzhang/ByteTrack) (Zhang et al., 2022) | MIT | The idea of motion-predicted matching. Our four-player tracker is an original implementation, and no code is copied |
| [padel_analytics](https://github.com/Joao-M-Silva/padel_analytics) by João Silva | CC BY-NC-SA 4.0 | Inspiration only. **No code is copied** (its licence is non-commercial and share-alike) |
| [PadelTracker100](https://zenodo.org/records/14653706) (Universidad de Málaga et al.) | CC BY 4.0 | Training and testing data for the ball model, downloaded into Colab by the notebook. Never committed |
| TrackNet (Huang et al., 2019) | Paper | The idea of a 3-frame heatmap network for small fast balls. Our BallNet is an original, smaller implementation |
| [PyTorch](https://pytorch.org/) | BSD-3-Clause | Training the ball model in Colab only (not needed to run it) |
| [Matplotlib](https://matplotlib.org/) | Matplotlib licence (PSF-based, BSD-compatible) | Drawing the PDF match report (installed with pip, not copied) |
| [FFmpeg](https://ffmpeg.org/) | LGPL/GPL | Reading audio, cutting the "rallies only" video and the highlight clips. Called as a separate program and never bundled |
