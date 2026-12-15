# Architecture

Padel Performance ("Court Log") is a static, offline-first PWA. There is no server:
every byte of data lives in the browser's IndexedDB on the device, and the user is
the only one who can move it elsewhere (backup files, or a future sync provider).

```
src/
  domain/      Pure, framework-free logic. No IndexedDB, no React.
    types.ts       Match, Dataset, BackupFile, Snapshot … + SCHEMA_VERSION
    dates.ts       Local-date helpers, UK date parsing, Monday weeks
    result.ts      W/D/L, streaks
    validate.ts    Match validation rules
    stats.ts       Dashboard / More tab aggregates
    calories.ts    MET-based calorie estimates
  data/        Everything that touches storage. No React.
    db.ts          Dexie database (tables: matches, goals, kv, snapshots)
    migrations.ts  Pure dataset migrations vN -> vN+1 (+ fixtures in /fixtures)
    dataset.ts     Read / write the whole dataset atomically
    snapshots.ts   Rolling snapshots (max 30, de-duplicated by content hash)
    repo.ts        Match CRUD (soft delete only), goals, profile, settings
    backup.ts      JSON + CSV export, backup reminder rules
    csvImport.ts   Flexible CSV / pasted-rows parser (UK dates)
    importer.ts    Preview + commit for JSON and CSV imports
    storage.ts     navigator.storage.persist()
    boot.ts        App start: migrate, daily snapshot, persist
    sync.ts        SyncProvider interface + NoopSyncProvider
    demo.ts        Demo dataset generator (only via Settings button)
  ui/          React components (tabs, sheets, charts, share card)
```

## Data-retention design

| Risk                              | Defence |
|-----------------------------------|---------|
| Browser evicts storage            | IndexedDB + `navigator.storage.persist()`; status shown in Settings |
| App update changes the data shape | `schemaVersion` on the stored dataset, every backup and every snapshot; pure, tested migrations; snapshot before migrating |
| Bad import / mis-tap / bug        | Snapshot before import, clear, delete, restore and migration; daily snapshot on open; last 30 kept |
| Deleted a match by mistake        | Soft delete (`deletedAt`) + Undo toast + "Recently deleted" (30 days) |
| Phone lost / reset                | One-tap JSON + CSV backup; reminder after 14 days or 10 new matches |
| "Clear all data"                  | Must type DELETE; a backup JSON is downloaded first; snapshot taken |
| Future cloud backup               | `SyncProvider` interface, no-op today |

Soft-deleted matches are never physically removed. After 30 days they drop out of the
"Recently deleted" list but stay in the database, backups and snapshots.

### Schema versions

* **v1** – pre-release shape: ratings stored as `opponent` / `personal` with `0`
  meaning "no rating", no `updatedAt` / `deletedAt`, goals as an array.
* **v2** – current shape (see `src/domain/types.ts`).

To change the shape: bump `SCHEMA_VERSION`, add `migrations[old]` in
`src/data/migrations.ts`, add a fixture `fixtures/backup-v<old>.json` and a test.
Never edit an existing migration.

## Key domain rules

* Result: win if setsWon > setsLost, loss if fewer, **draw if equal**. Draws break streaks.
* Ratings are `null` when missing (rating 0 → null). Nulls are excluded from all averages
  and charts; displayed as "—".
* Fatigue = hours played in the 7 calendar days ending on the match date (inclusive,
  including the match itself).
* Calories: MET = 5 + (opp − 1) × 3/9 (6 when unrated); kcal = MET × 3.5 × kg / 200 × min.
