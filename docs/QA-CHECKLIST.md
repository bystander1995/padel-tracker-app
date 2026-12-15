# Manual QA checklist

Run through this on a real phone after each release. Tick each item as it passes.

## Install and offline
- [ ] Open the live link in Chrome on Android. The page loads with the navy and blue theme and the custom fonts.
- [ ] Use ⋮ → **Install app / Add to Home screen**. The icon appears on the home screen as "Court Log".
- [ ] Open from the home screen. It opens full screen, with no browser bar.
- [ ] Turn on **Aeroplane mode**, close the app fully, and reopen it. It loads with all your data and the fonts still look right.
- [ ] While offline, log a match, then edit it and delete it. Everything works.
- [ ] Turn Aeroplane mode off. Nothing is lost.
- [ ] **Settings → Storage protected** shows **yes** (once installed).

## Logging
- [ ] **Log match** opens a bottom sheet. Date defaults to today, and the UK date is shown under the picker.
- [ ] The sets preview updates live: 2 of 3 shows "2–1 (Win)", 1 of 2 shows "1–1 (Draw)".
- [ ] Sets won can't go above sets played. Hours step by 0.25.
- [ ] Ratings show "Not rated" until touched, and **Clear** sets them back. Opponent goes in 0.5 steps, personal in whole numbers.
- [ ] A future date can't be saved.
- [ ] A match with no ratings shows "—" in history and doesn't change the averages.

## Dashboard
- [ ] The hero shows set win % large, the record (W–D–L only when there are draws), match win %, streak and matches.
- [ ] Delete a match, then tap **Undo**. The match comes back.
- [ ] Delete a match and let the toast go. **Settings → Recently deleted** lists it, and **Restore** works.
- [ ] Win rate vs opponent strength has one row per rating actually used, with blue, grey and red bars and the percentages.
- [ ] The performance trend has gaps for unrated matches, coloured dots and a dashed opponent line.
- [ ] **Share** opens the share sheet (or downloads a PNG) with a square stats card.

## More and Calories
- [ ] Monthly summary arrows move between months. Targets can be set for this month and future months, but past months are read-only.
- [ ] The fatigue and rest charts appear once there are 3 or more rated matches.
- [ ] Calories shows the "Add your weight" prompt first. The kg/lb toggle converts the value. Totals, "on pace for", and the 12-week chart and list (Monday starts) all show, labelled as estimates.

## Backup, import, restore
- [ ] **Back up now** downloads both a `.json` and a `.csv` file with today's date. The dashboard backup banner disappears.
- [ ] Import the sample CSV (`fixtures/sample-import.csv`). The preview shows 5 new, 1 duplicate skipped and 5 invalid skipped, each with a reason. Confirming adds them.
- [ ] Import the same file again. Everything is skipped as a duplicate.
- [ ] Import the JSON backup with **Merge**: nothing is duplicated. With **Replace**: the data matches the backup exactly.
- [ ] **Restore from snapshot** lists snapshots with date, reason and match count, and restoring one works.
- [ ] **Clear all data** stays disabled until you type `DELETE`, downloads a backup first, then clears. Restoring the "Before clear all" snapshot brings everything back.
- [ ] **Load demo data** fills the charts, and **Remove demo data** removes only the demo matches.

## Accessibility and layout
- [ ] Everything can be used one-handed in portrait, and the layout still works in landscape.
- [ ] With **Remove animations** (Android accessibility) switched on, there are no chart or sheet animations.
- [ ] Tap targets are comfortably large, and the text is readable in bright light.
