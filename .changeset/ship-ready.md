---
"derive-dashboards": minor
---

**A dashboard can be deleted, and a new one starts on its dates.** An editor with `manage` deletes a published dashboard from the edit bar (`POST /dashboards/archive`): it leaves every list, its open drafts close, and its versions are kept. A built-in is refused with `ARCHIVE_REFUSED`. A new dashboard starts with a Period filter on the last 30 days, and a new widget starts on the range the dashboard or most of its tiles read.

Reading fixes from a ship-readiness pass:

- A typed formula with no format reads by its shape: a ratio of like measures is a percent, a sum of like measures keeps their unit.
- A plain exact decimal keeps only the places it needs (277.5, not 277.50).
- A sum or count of whole values is typed `int`, so its axis steps in whole numbers.
- A change from zero reads "from none".
- A heatmap draws rows in a dimension's declared `values` order.
- A density chart of a duration writes every edge in one unit.
- Field names with underscores read as words, and a source may name itself (`label`).
- Enter on a chart where nothing opens says so.
- A drill trend opens on the last bar with a value.
- A record's heading uses its noun.
- A drill matches a mark by its label.

Builder fixes:

- The table preview shows five rows and the totals.
- Escape clears the search before it closes the picker.
- Picker groups are ordered by their best match.
- The time summary names its comparison.
- Auto titles keep acronyms.
- The search box reads "Search measures".

Notes now stay put when filters change. A title saves after a pause in typing.
