# Merge plan: video beta → real app (DRAFT, don't do this yet)

Nothing gets merged until Harry says OK. This is the plan for when he's happy with the beta.

## Important: which app is live (corrected 17 Dec)
The app Harry uses every day is built from **`main`** and published at `/padel-tracker-app/`. It's a
separate codebase from `claude/project-thread-hfidyd`, which the video beta was built on, and the two
don't share git history. Both use a browser database called `padel-performance`, so they must never
both be live on the site at once without checking that their data formats match.

So the merge is really a **port**: copy the video code (`src/video/`, `src/ui/video/`, `pipeline/`)
onto `main` and wire it into main's More screen, instead of merging the `video-beta` branch. The video
code only talks to its own `padel-performance-video` database and reads the match list, so it
ports cleanly. The alternative, replacing main with the hfidyd app, needs Harry's separate decision
and a data-compatibility test first.

Also: main's own `deploy.yml` publishes main alone on every push to main, which removes `/video-beta/`
from the site until `beta-pages.yml` is run again. The merge PR should change `deploy.yml` so that it
publishes both, or the beta ends.

## What the merge changes
- Adds the video screens (More → Video analyses / Prepare a match video) to the real app.
- Adds **one new, separate browser database** called `padel-performance-video`. The match database
  (`padel-performance`) and its schema (version 1) are **not changed**, so match data needs no
  migration. Undoing the merge leaves match data exactly as it was. At most, the empty or extra video
  database can be deleted.
- Adds the `pipeline/` folder and the Colab notebook. These don't affect the app's build.

## Steps
1. **Fresh backup of real data** (Harry, on the phone): in the real app, Settings → Back up now, and keep
   the `.json` and `.csv` somewhere safe, such as Google Drive. Check the file opens and the match count looks right.
2. **Video beta data** (optional): beta → More → Video analyses → *Back up video analyses*. After the merge,
   import that file in the real app to bring over analyses and point tags. It merges and never overwrites.
3. **Code** (Claude, on GitHub): open a pull request into `main` that ports the video code (see above). In it:
   - Show the video sections in the real app behind a setting (Settings → "Video analysis (beta)"), off by default,
     instead of `IS_BETA`.
   - Keep `.env.beta` and the `video-beta` web path for continued beta testing.
   - Note that tags now carry an optional `starred` field. It's in the separate video database, with no index, so it needs no migration.
4. **Tests**: all app and pipeline tests pass in CI, including `src/video/videoStore.test.ts`, "does not touch the
   match database". Manual check: open the real app with existing data, confirm the match count and dashboard
   are unchanged, then import one analysis.
5. **Rollback**: revert the pull request. Match data is unaffected because its database was never changed.
   If wanted, delete the `padel-performance-video` database (browser site settings).

## If the match database ever does need a change
Follow `src/data/migrations.ts`: add a new `db.version(n)` block (never edit old ones), take a
`before-migration` snapshot (the app already does this automatically), add an old-version fixture and a
test that migrates it, and make sure the change only adds fields.
