# Court Log Video BETA

A separate build of the app for developing video analysis. It is kept apart from the real app so
real match data is never touched.

| | Real app | Video beta |
|---|---|---|
| Git branch | `claude/project-thread-hfidyd` (later `main`) | `video-beta` |
| Start locally | `npm run dev` (port 5173) | `npm run beta` (port 5174) |
| Browser database (IndexedDB) | `padel-performance` | `court-log-video-beta` |
| Installed app name | Padel Performance / Court Log | Court Log Video BETA / Court Log β |
| Web path | `/padel-tracker-app/` | `/padel-tracker-app/video-beta/` |

The database name comes from `.env.beta` (`VITE_DB_NAME`). `src/flavour.ts` refuses to start a beta
build that points at the real database, and `src/flavour.test.ts` checks this.

## Giving the beta a copy of your data

1. In the real app: Settings → Back up now. Save the `.json` file somewhere outside this repo.
2. In the beta: Settings → Import → choose that file → Replace or Merge.

The beta now has its own copy. Nothing the beta does can change the real app's database.

## Never commit

Videos, model weights, backups, CSV exports and analysis output are listed in `.gitignore`.
Keep them in a folder outside the repo, or in `beta-data/` / `video-data/` (both ignored).
