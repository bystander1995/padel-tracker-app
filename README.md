# Padel Performance (Court Log)

A mobile-first, offline Progressive Web App for tracking padel matches and performance.
All data stays on your phone in IndexedDB; nothing is sent anywhere.

**Stack:** Vite · React · TypeScript (strict) · Dexie · Recharts · PapaParse · vite-plugin-pwa · Vitest + Testing Library

## Features

- **Log a match** in a few taps: sets played/won (live "2–1 (Win)" preview), hours, opponent and personal ratings, partner, notes. Edit any match later.
- **Dashboard:** scoreboard with Set Win %, W–(D–)L record, match win rate and current streak; all-time stats; best win/loss streaks; recent form; win rate against each exact opponent rating; partner breakdown; performance trend; match history with delete + undo.
- **More:** monthly summary with an hours target and progress bar; fatigue vs performance; rest vs performance; rating mismatches.
- **Calories:** MET-based estimates (intensity from opponent rating), this month with "on pace for", and the last 12 weeks.
- **Share** a square PNG stats card (Web Share API where available, otherwise downloads).
- **Import** your Google Sheets history (CSV file or pasted rows, UK dates).

## Development

```bash
npm install
npm run dev        # http://localhost:5173/padel-tracker-app/
npm test           # unit + UI tests
npm run typecheck
npm run build      # production build in dist/
npm run preview    # serve the build (service worker active)
```

Try the charts: **Settings ⚙ → Load demo data** (never loaded automatically). Restore the
"Before demo data" snapshot to remove it again.

## Deploying to GitHub Pages

1. Push to GitHub. In the repository go to **Settings → Pages** and set **Source** to **GitHub Actions**.
2. Pushing to `main` runs `.github/workflows/deploy.yml`: type-check, tests, build, deploy.
3. The app is served at `https://<user>.github.io/<repo>/`.

The Vite `base` defaults to `/padel-tracker-app/`; the workflow sets it from the repository
name (`BASE_PATH`). For a user page or custom domain build with `BASE_PATH=/`.

## Installing on your phone

**Android (Chrome):** open the site → ⋮ menu → **Install app** (or **Add to Home screen**) → Install.
Open the app once while online; after that it works fully offline.

**iPhone (Safari):** open the site → Share → **Add to Home Screen**. (iOS may clear data for
sites not added to the home screen, so do install it, and keep backups.)

After installing, check **Settings → Storage protected**. "Yes" means the browser has agreed
not to evict the data.

## Data retention design

Not losing data is the core requirement. Layers of protection:

1. **IndexedDB via Dexie**, never just localStorage. `navigator.storage.persist()` is requested on start; the result is shown in Settings.
2. **Schema versioning.** The stored dataset, every backup file and every snapshot carries `schemaVersion`. On start, older data is snapshotted and then migrated by pure, tested functions in `src/data/migrations.ts`. A migration that changes the match count aborts. Data from a newer app version is refused, not overwritten.
3. **Rolling snapshots.** A full copy of the data is saved to a separate IndexedDB table once a day on open and before every import, clear, delete, restore, demo load and migration. The newest 30 are kept (identical consecutive snapshots are skipped). **Settings → Restore from snapshot** lists them with date and match count.
4. **No hard deletes.** Deleting sets `deletedAt` (Undo toast). **Recently deleted** restores for 30 days; rows stay in the database and in backups after that.
5. **Export.** **Backup** downloads `padel-backup-YYYY-MM-DD.json` (everything: matches including deleted ones, goals, profile, settings, schemaVersion) and `padel-matches-YYYY-MM-DD.csv`.
6. **Reminders.** A dashboard banner appears when 14+ days or 10+ new matches have passed since the last backup.
7. **Import.** JSON (merge or replace) and CSV both show a preview with new / duplicate / invalid counts and row-level reasons before anything changes, and take a snapshot first. Duplicates are matched on date + hours + sets played + sets won + opponent rating.
8. **Clear all data** requires typing `DELETE` and downloads a backup first. Snapshots survive a clear.
9. **Sync (future).** `src/data/sync.ts` defines a `SyncProvider` interface; only a no-op provider exists. Its comments describe how to add Google Drive or a Gist.

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the module layout and how to add a schema migration.

## CSV import format

Headers are matched flexibly (case and punctuation ignored):

| Field | Example headers |
|---|---|
| Date | `Date` — **DD/MM/YYYY**, DD/MM/YY or ISO. Never read as US format. |
| Hours | `Hours`, `Hrs`, `Duration` (`1.5` or `1:30`) |
| Sets played | `Sets Played`, `Sets` |
| Sets won | `Sets Won`, `Won` |
| Opponent rating | `Avg Opponent`, `Opponent rating` |
| Personal rating | `Avg Personal`, `Performance` |
| Partner / Notes | `Partner`, `Notes`, `Comments` (optional) |

Blank rating cells mean "not rated". Rows with a rating of 0, a future date or more sets won
than played are skipped with the reason shown. Ratings off the allowed step (opponent 0.5,
personal 1) are rounded, and the preview lists each one. See
[`fixtures/sample-import.csv`](fixtures/sample-import.csv). Pasted rows without a header are
read as: date, sets played, sets won, hours, opponent, personal, partner, notes.

## Rules

- **Result:** win if sets won > sets lost, loss if fewer, **draw if equal**. Draws are their own category and break streaks.
- **Ratings** are `null` when missing (0 counts as missing) and are left out of every average and chart; shown as "—".
- **Calories (estimate):** MET = 5 at opponent rating 1 rising linearly to 8 at 10 (6 if unrated); kcal = MET × 3.5 × kg ÷ 200 × minutes.
- **Fatigue:** hours played in the 7 days ending on the match date, including that match.

## Testing

`npm test` covers dates and UK parsing, results and streaks, all stats, calories, the storage
layer, migrations (from `fixtures/backup-v1.json`), snapshots (rolling, daily, restore), soft
delete/restore, CSV parsing of the sample file, JSON and CSV export/import round trips, backup
reminders, and the main UI flows. The manual checklist is in [`docs/QA-CHECKLIST.md`](docs/QA-CHECKLIST.md).
