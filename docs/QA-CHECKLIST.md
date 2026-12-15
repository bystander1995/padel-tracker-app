# Manual QA checklist

Run through this before each release (on a real Android phone where noted).

## Install and offline
- [ ] Open the GitHub Pages URL in Chrome on Android. Menu → **Install app** / **Add to Home screen** appears.
- [ ] Installed icon shows the navy court logo; app opens full-screen with no browser bar.
- [ ] Settings → Storage shows **Storage protected: Yes** (after installing).
- [ ] Turn on aeroplane mode, close the app fully, reopen it: it loads, fonts look right, data is all there.
- [ ] While offline, log a match: it saves and appears on the dashboard.
- [ ] Back online, deploy a new version: an "New version available" toast appears; tapping Update reloads and data is intact.

## Logging
- [ ] Log match opens a bottom sheet; date defaults to today; future dates can't be picked.
- [ ] Preview reads "2–1 (Win)", "2–2 (Draw)", "1–2 (Loss)" as sets change. Sets won can't exceed sets played.
- [ ] Ratings start as "Not rated"; leaving them untouched stores no rating (history shows "—").
- [ ] Partner field suggests earlier partners. Edit a match and change partner/notes.
- [ ] Works one-handed in portrait and in landscape.

## Data retention
- [ ] Delete a match → Undo toast restores it. Delete again → it appears in Settings → Recently deleted → Restore works.
- [ ] Settings → Backup downloads `padel-backup-YYYY-MM-DD.json` and `padel-matches-YYYY-MM-DD.csv`.
- [ ] Backup banner appears on the dashboard after 10 new matches (use demo data) and disappears after backing up.
- [ ] Import the JSON backup with **Merge**: preview shows all as duplicates, nothing added.
- [ ] Import the JSON with **Replace**: data matches the backup.
- [ ] Import `fixtures/sample-import.csv`: preview shows 6 new, 1 duplicate, 3 invalid (rating 0, future date, sets won > played) with reasons.
- [ ] Paste rows copied from Google Sheets (tab-separated) and preview them.
- [ ] Settings → Restore from snapshot lists snapshots with date and match count; restoring one works.
- [ ] Clear all data: button stays disabled until DELETE is typed; a backup JSON downloads first; a snapshot can bring the data back.
- [ ] Load demo data, then restore the "Before demo data" snapshot to remove it.

## Stats and charts (with demo data)
- [ ] Hero: Set Win % large, record shows W–D–L when draws exist, streak, total matches.
- [ ] Opponent strength rows use exact ratings (2.5, 3, 3.5…), bars blue/grey/red, percentages add to 100%.
- [ ] Trend chart: gaps at unrated matches, coloured dots, dashed opponent line.
- [ ] More tab: month arrows; target editable for this and future months only, read-only for past months.
- [ ] Calories tab: "Add your weight" prompt until weight entered; kg/lb toggle; 12 weekly bars starting Mondays.
- [ ] Share: on Android, the share sheet opens with a square PNG; on desktop, the PNG downloads.

## Accessibility
- [ ] With reduced motion enabled in OS settings, sheets appear without animation.
- [ ] All buttons reachable and labelled with TalkBack; tap targets at least 44px.
